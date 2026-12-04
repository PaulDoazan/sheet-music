<script setup lang="ts">
/**
 * Page de l'éditeur : lignes de 4 mesures empilées, toutes les portées par ligne.
 * - Toucher une zone vide d'une portée : aperçu de la note (glisser pour ajuster), posée au relâcher → `place`.
 * - Toucher un élément → `tapElement`.
 * - Glisser un élément (en x et en y) → `moveNote` : lâché tout près d'une autre note, il s'aimante
 *   sur elle et forme un accord ; une note d'accord glissée en x s'en décroche.
 * - Toucher la clé d'une portée (début de ligne) → petit menu Sol / Fa → `setClef`.
 * - Toucher le nom d'une portée → `focusStaff` (zoom sur cette seule portée, `zoom` > 1 : défilement horizontal).
 * - Sélection multiple : toucher une zone vide → `tapMeasure`.
 * - L'aperçu de pose est décalé à gauche du doigt (pour rester visible) ; la note est posée sous l'aperçu.
 * - Glisser une barre de mesure intermédiaire → `resizeLine` (largeurs fixes, jamais adaptées au contenu).
 * - Défilement : molette, gouttière de gauche (noms des voix) ou deux doigts.
 * Le dessin VexFlow ne dépend que de la partition, de la largeur et du thème ; sélection/lecture = classes CSS.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useTheme } from 'vuetify'
import { mdiClose, mdiMagnifyPlusOutline, mdiPlus } from '@mdi/js'
import {
  Accidental,
  Beam,
  Dot,
  Formatter,
  Fraction,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  Voice as VexVoice,
} from 'vexflow/bravura'
import {
  chordGroups,
  diatonicIndex,
  keyAlter,
  LINE_MEASURES,
  measureBeats,
  measureFill,
  pitchToVexKey,
  SOLFEGE,
  type Clef,
  type Note,
  type Pitch,
  type Score,
  type Staff,
  VEX_KEY,
  withKey,
} from '@/music/model'
import { barsFromFractions, dragFractions, lineFractions } from './barDrag'
import { LINE_SPACING } from './layout'
import { pitchAtStep } from './pitchFromY'
import { ledgerSteps, resolveStep, stepAtY } from './placeGesture'
import { hitElement } from './hit'
import PlacePreview from './PlacePreview.vue'
import type { MoveTarget } from './moveTarget'

const props = withDefaults(
  defineProps<{
    score: Score
    selectedIds?: string[]
    playingIds?: string[]
    mutedStaves?: boolean[]
    multi?: boolean
    /** « Vérifier le rythme » : mesures incomplètes / trop pleines en rouge. */
    checkRhythm?: boolean
    /** Portée affichée seule (zoom), ou null : toutes. */
    focusStaff?: number | null
    /** Agrandissement (1 = la page tient en largeur). */
    zoom?: number
    /** « Ajouter une voix » désactivé (maximum atteint). */
    staffLimit?: boolean
  }>(),
  {
    selectedIds: () => [],
    playingIds: () => [],
    mutedStaves: () => [],
    multi: false,
    checkRhythm: false,
    focusStaff: null,
    zoom: 1,
    staffLimit: false,
  },
)
const emit = defineEmits<{
  place: [staff: number, measure: number, index: number, pitch: Pitch]
  tapElement: [id: string]
  moveNote: [id: string, target: MoveTarget]
  focusStaff: [staff: number]
  addStaff: []
  tapMeasure: [staff: number, measure: number]
  setClef: [staff: number, clef: Clef]
  addLine: [at: number]
  removeLine: [line: number]
  resizeLine: [line: number, fractions: number[]]
}>()

// --- géométrie (unités logiques VexFlow ; px = logique × scale) --------------------------------
const STAFF_H = 4 * LINE_SPACING
const STAFF_GAP = 6 * LINE_SPACING
const SYS_MARGIN = 4 * LINE_SPACING // au-dessus de la 1re portée / sous la dernière d'une ligne
const SYS_GAP = 2 * LINE_SPACING
const LEFT = 56 // gouttière des noms de voix
const RIGHT = 26 // boutons d'insertion / suppression de ligne
const MIN_MEASURE_W = 40 // largeur minimale d'une mesure (glisser de barre)
const PREVIEW_OFFSET_PX = 44 // décalage de l'aperçu à gauche du doigt (px écran)
const BAR_HIT_PX = 12 // tolérance pour attraper une barre (px écran)
const BAR_DRAG_PX = 6 // glissement horizontal minimal avant de déplacer une barre (px écran)
const DRAG_PX = 6 // glissement minimal avant de déplacer une note (px écran)
const SNAP_X = 12 // aimantation d'une note glissée sur l'abscisse d'une autre (unités logiques)


interface ElemBox {
  id: string
  x: number
  y: number
  /** Rang dans la mesure. */
  index: number
  /** Tête de l'accord (id de la note elle-même si elle est seule). */
  head: string
  rest: boolean
}
interface MeasureBox {
  line: number
  staff: number
  measure: number
  x0: number
  x1: number
  top: number // y de la ligne du haut
  elems: ElemBox[]
  /** Mesure incomplète ou trop pleine (points exclus). */
  bad: boolean
}
interface LineGeo {
  start: number // début des notes de la 1re mesure
  end: number // fin de ligne
  bars: number[] // 3 barres intermédiaires
  top: number // haut de la 1re portée
  bottom: number // bas de la dernière portée
}

const root = ref<HTMLDivElement>()
const canvas = ref<HTMLDivElement>()
const viewW = ref(0)
const viewH = ref(0)
const scale = ref(1)
const pageH = ref(0)
const pageW = ref(0)
const boxes = ref<MeasureBox[]>([])
const lineTops = ref<{ top: number; height: number }[]>([])
const lineGeo = ref<LineGeo[]>([])
const theme = useTheme()

const colors = computed(() => {
  const c = theme.global.current.value.colors
  return { ink: c.ink as string, muted: c['ink-2'] as string }
})

const lineCount = computed(() => Math.max(1, Math.ceil((props.score.measureCount ?? LINE_MEASURES) / LINE_MEASURES)))
/** Portées dessinées : la portée zoomée seule, sinon toutes. */
const shown = computed(() => {
  const f = props.focusStaff
  return f != null && f >= 0 && f < props.score.staves.length ? [f] : props.score.staves.map((_, i) => i)
})
const systemH = computed(() => {
  const n = shown.value.length
  return SYS_MARGIN * 2 + n * STAFF_H + (n - 1) * STAFF_GAP
})

function shortName(s: Staff, i: number) {
  const name = s.name ?? `Voix ${i + 1}`
  const m = /^(\S+)(?:\s+(\d+))?$/.exec(name)
  if (!m) return name.split(/\s+/).map((w) => w[0]?.toUpperCase() ?? '').join('')
  const base = m[1].length > 4 ? `${m[1].slice(0, 3)}.` : m[1]
  return m[2] ? `${base} ${m[2]}` : base
}
const CLEF_CHOICES: { value: Clef; label: string; glyph: string }[] = [
  { value: 'treble', label: 'Clé de Sol', glyph: '𝄞' },
  { value: 'bass', label: 'Clé de Fa', glyph: '𝄢' },
]
// redessin (clé changée, zoom, ajout de voix…) : le menu n'a plus de position fiable
watch(
  () => [props.score.staves.length, props.focusStaff, props.zoom],
  () => (clefMenu.value = null),
)

/** Très court (petite échelle, la gouttière est étroite) : initiales + numéro (« V1 », « MD »). */
function tinyName(s: Staff, i: number) {
  const name = s.name ?? `Voix ${i + 1}`
  return name
    .split(/\s+/)
    .map((w) => (/^\d+$/.test(w) ? w : (w[0]?.toUpperCase() ?? '')))
    .join('')
}
const names = computed(() => props.score.staves.map(scale.value < 0.9 ? tinyName : shortName))
const tiny = computed(() => scale.value < 0.9)

const displayKey = (p: Pitch, staff: Staff) => pitchToVexKey({ ...p, octave: p.octave - (staff.clefOctave ?? 0) })
/** Ligne d'accroche des silences : la pause (ronde) pend sous la 4e ligne. */
const restKey = (staff: Staff, d: string = 'q') =>
  d === 'w' ? (staff.clef === 'bass' ? 'f/3' : 'd/5') : staff.clef === 'bass' ? 'd/3' : 'b/4'
const measuresOf = (si: number) => props.score.staves[si]?.voices[0]?.measures ?? []

function draw() {
  const el = canvas.value
  if (!el || viewW.value < 50) return
  el.innerHTML = ''
  const score = props.score
  const staves = score.staves
  const order = shown.value
  const n = order.length
  if (!n) return
  const pm = measureBeats(score.timeSignature)
  const ts = `${score.timeSignature[0]}/${score.timeSignature[1]}`
  const isPiano = order.some((si) => (staves[si].program ?? 0) < 8)

  // Échelle : 4 mesures lisibles en largeur, et si possible une ligne entière en hauteur (sans descendre sous 0,8).
  // Le zoom agrandit le tout sans resserrer les mesures : la page déborde en largeur et défile.
  const s0 = Math.max(0.6, Math.min(1.4, viewW.value / 720, Math.max(0.8, viewH.value / systemH.value)))
  const z = Math.max(1, props.zoom)
  const s = s0 * z
  scale.value = s
  const logicalW = viewW.value / s0
  const sysH = systemH.value
  const lines = lineCount.value
  const totalH = lines * sysH + (lines - 1) * SYS_GAP
  pageH.value = totalH * s
  pageW.value = viewW.value * z

  const renderer = new Renderer(el, Renderer.Backends.SVG)
  renderer.resize(viewW.value * z, totalH * s)
  const ctx = renderer.getContext()
  el.querySelector('svg')!.setAttribute('viewBox', `0 0 ${logicalW} ${totalH}`)
  ctx.setFillStyle(colors.value.ink)
  ctx.setStrokeStyle(colors.value.ink)

  const out: MeasureBox[] = []
  const tops: { top: number; height: number }[] = []
  const geo: LineGeo[] = []
  const key = score.keySignature ?? 0
  for (let line = 0; line < lines; line++) {
    const sysTop = line * (sysH + SYS_GAP)
    tops.push({ top: sysTop * s, height: sysH * s })
    const staffTops = order.map((_, k) => sysTop + SYS_MARGIN + k * (STAFF_H + STAFF_GAP))

    // 1) éléments de chaque mesure (un accord = une StaveNote à plusieurs têtes)
    type Built = { voice: VexVoice; notes: StaveNote[]; model: (Note[] | null)[]; beams: Beam[]; bad: boolean; content: Note[] }
    const rows: Built[][] = []
    for (let k = 0; k < LINE_MEASURES; k++) {
      const mi = line * LINE_MEASURES + k
      rows.push(
        order.map((si) => {
          const staff = staves[si]
          const content = measuresOf(si)[mi] ?? []
          const fill = measureFill(content, pm)
          const notes: StaveNote[] = []
          const model: (Note[] | null)[] = []
          const altered = new Map<string, number>()
          for (const [a, b] of chordGroups(content)) {
            const note = content[a]
            let sn: StaveNote
            let group: Note[] = [note]
            if (!note.pitch) {
              sn = new StaveNote({ keys: [restKey(staff, note.duration)], duration: `${note.duration}r`, dots: note.dots ?? 0, clef: staff.clef })
              sn.setAttribute('id', note.id)
            } else {
              // têtes triées du grave à l'aigu : l'ordre des clés = l'ordre des têtes et des ordonnées
              group = content
                .slice(a, b)
                .filter((x) => x.pitch)
                .sort((x, y) => diatonicIndex(x.pitch!) - diatonicIndex(y.pitch!) || (x.pitch!.alter ?? 0) - (y.pitch!.alter ?? 0))
              sn = new StaveNote({
                keys: group.map((x) => displayKey(x.pitch!, staff)),
                duration: note.point ? 'q' : note.duration,
                dots: note.point ? 0 : (note.dots ?? 0),
                clef: staff.clef,
                auto_stem: true,
              })
              group.forEach((x, i) => {
                const pk = `${x.pitch!.step}${x.pitch!.octave}`
                const alter = x.pitch!.alter ?? 0
                // altération dessinée seulement si elle diffère de l'armure (ou de la précédente de la mesure)
                const current = altered.get(pk) ?? keyAlter(key, x.pitch!.step)
                if (alter !== current) sn.addModifier(new Accidental(alter === 1 ? '#' : alter === -1 ? 'b' : 'n'), i)
                altered.set(pk, alter)
              })
              sn.setLedgerLineStyle({ fillStyle: colors.value.ink, strokeStyle: colors.value.ink, lineWidth: 1.4 })
              if (note.point) sn.getStem()?.setVisibility(false)
              // accord : chaque tête porte l'id de sa note (sélection / lecture tête par tête)
              if (group.length > 1) {
                sn.setAttribute('id', `chord-${note.id}`)
                group.forEach((x, i) => sn.noteHeads[i]?.setAttribute('id', x.id))
              } else sn.setAttribute('id', note.id)
            }
            if (note.dots && !note.point) Dot.buildAndAttach([sn], { all: true })
            notes.push(sn)
            model.push(group)
          }
          // pas de silences de remplissage : seule une mesure vide montre sa pause, centrée
          if (fill.state === 'empty') {
            const r = new StaveNote({ keys: [restKey(staff, 'w')], duration: 'wr', clef: staff.clef })
            r.setStyle({ fillStyle: colors.value.muted, strokeStyle: colors.value.muted })
            r.setCenterAlignment(true)
            notes.push(r)
            model.push(null)
          }
          const voice = new VexVoice({ num_beats: score.timeSignature[0], beat_value: score.timeSignature[1] }).setMode(
            VexVoice.Mode.SOFT,
          )
          voice.addTickables(notes)
          const beamable = notes.filter((_, j) => model[j]?.[0].pitch && !model[j]?.[0].point)
          const groups = score.timeSignature[1] === 8 ? [new Fraction(3, 8)] : [new Fraction(1, 4)]
          const beams = beamable.length > 1 ? Beam.generateBeams(beamable, { groups }) : []
          return { voice, notes, model, beams, content, bad: fill.state === 'over' || fill.state === 'under' }
        }),
      )
    }

    // 2) largeurs fixes (fractions choisies par glisser de barre, égales par défaut), jamais adaptées au contenu
    const fr = lineFractions(score.lineWidths?.[line])
    const probe = order.map((si, k) => {
      const staff = staves[si]
      const st = new Stave(LEFT, staffTops[k], 100, { space_above_staff_ln: 0, space_below_staff_ln: 0 })
      st.addClef(staff.clef, 'default', staff.clefOctave === -1 ? '8vb' : undefined)
      if (key) st.addKeySignature(VEX_KEY[key])
      if (line === 0) st.addTimeSignature(ts)
      return st
    })
    const startOffset = Math.max(...probe.map((st) => st.getNoteStartX())) - LEFT
    const usable = logicalW - LEFT - RIGHT - startOffset
    geo.push({
      start: LEFT + startOffset,
      end: logicalW - RIGHT,
      bars: barsFromFractions(fr, LEFT + startOffset, logicalW - RIGHT),
      top: staffTops[0],
      bottom: staffTops[n - 1] + STAFF_H,
    })
    let x = LEFT
    rows.forEach((row, k) => {
      const area = usable * fr[k]
      const sts =
        k === 0
          ? probe
          : order.map((_, k) => new Stave(x, staffTops[k], 100, { space_above_staff_ln: 0, space_below_staff_ln: 0 }))
      const start = k === 0 ? LEFT + startOffset : x
      sts.forEach((st) => {
        st.setNoteStartX(start)
        st.setWidth(start - x + area)
        st.setContext(ctx).draw()
      })
      if (n > 1) {
        if (k === 0) {
          new StaveConnector(sts[0], sts[n - 1]).setType(isPiano ? 'brace' : 'bracket').setContext(ctx).draw()
          new StaveConnector(sts[0], sts[n - 1]).setType('singleLeft').setContext(ctx).draw()
        }
        if (isPiano) new StaveConnector(sts[0], sts[n - 1]).setType('singleRight').setContext(ctx).draw()
      }
      const f = new Formatter()
      row.forEach((b) => f.joinVoices([b.voice]))
      f.format(
        row.map((b) => b.voice),
        Math.max(20, area - 18),
      )
      row.forEach((b, r) => {
        b.voice.draw(ctx, sts[r])
        b.beams.forEach((beam) => beam.setContext(ctx).draw())
        out.push({
          line,
          staff: order[r],
          measure: line * LINE_MEASURES + k,
          x0: x,
          x1: x + (start - x) + area,
          top: staffTops[r],
          bad: b.bad,
          elems: b.notes.flatMap((sn, j) => {
            const group = b.model[j]
            if (!group) return []
            const cx = (sn.getNoteHeadBeginX() + sn.getNoteHeadEndX()) / 2
            const ys = sn.getYs()
            return group.map((note, i) => ({
              id: note.id,
              x: cx,
              y: note.pitch ? ys[i] : staffTops[r] + STAFF_H / 2,
              index: b.content.indexOf(note),
              head: group[0].pitch ? (b.content.find((c) => group.includes(c)) ?? note).id : note.id,
              rest: !note.pitch,
            }))
          }),
        })
      })
      x += start - x + area
    })
  }
  boxes.value = out
  lineTops.value = tops
  lineGeo.value = geo
  applyClasses()
}

// --- sélection / lecture ---------------------------------------------------------------------
let marked: Element[] = []
function applyClasses() {
  const svg = canvas.value?.querySelector('svg')
  if (!svg) return
  marked.forEach((e) => e.classList.remove('is-selected', 'is-playing'))
  marked = []
  const mark = (id: string, cls: string) => {
    const g = svg.querySelector(`#vf-${CSS.escape(id)}`)
    if (g) {
      g.classList.add(cls)
      marked.push(g)
    }
  }
  if (props.playingIds.length) props.playingIds.forEach((id) => mark(id, 'is-playing'))
  else props.selectedIds.forEach((id) => mark(id, 'is-selected'))
}

const overlays = computed(() =>
  boxes.value
    .filter((b) => b.bad && props.checkRhythm)
    .map((b) => ({
      key: `${b.staff}-${b.measure}`,
      left: b.x0 * scale.value,
      width: (b.x1 - b.x0) * scale.value,
      top: (b.top - LINE_SPACING) * scale.value,
      height: (STAFF_H + 2 * LINE_SPACING) * scale.value,
    })),
)
const nameTags = computed(() =>
  boxes.value
    .filter((b) => b.measure % LINE_MEASURES === 0)
    .map((b) => ({
      key: `${b.line}-${b.staff}`,
      staff: b.staff,
      top: (b.top + STAFF_H / 2) * scale.value,
      text: names.value[b.staff],
      muted: !!props.mutedStaves[b.staff],
    })),
)

// --- geste : pose / sélection / changement de hauteur -----------------------------------------
interface Gesture {
  pointerId: number
  kind: 'place' | 'element' | 'drag' | 'measure' | 'bar'
  box?: MeasureBox
  /** glisser de barre : ligne et barre (0…2) */
  line?: number
  bar?: number
  id?: string
  startX?: number
  startY: number
  lx: number
  ly: number
  /** glisser de note : mesure visée et accord sur lequel la note est aimantée */
  target?: MeasureBox
  snap?: { x: number; head: string } | null
}
const gesture = ref<Gesture | null>(null)
const barGuide = ref<{ line: number; bar: number; x: number; fractions: number[] } | null>(null)
const hoverBar = ref(false)
const hoverClef = ref(false)
/** Menu de choix de clé ouvert sur une portée (coordonnées logiques du coin de la clé). */
const clefMenu = ref<{ staff: number; x: number; y: number } | null>(null)
/** Zone de clé (début de ligne, avant les notes) sous le pointeur : la portée, sinon null. */
function clefAt(lx: number, ly: number): { staff: number; top: number } | null {
  for (const b of boxes.value) {
    if (b.measure % LINE_MEASURES !== 0) continue
    const g = lineGeo.value[b.line]
    if (!g || lx < LEFT || lx >= g.start) continue
    if (ly >= b.top - LINE_SPACING && ly <= b.top + STAFF_H + LINE_SPACING) return { staff: b.staff, top: b.top }
  }
  return null
}
function chooseClef(clef: Clef) {
  const m = clefMenu.value
  clefMenu.value = null
  if (m) emit('setClef', m.staff, clef)
}
const preview = ref<{ x: number; step: number; staff: number; top: number; cancelled: boolean; rest?: boolean; snapped?: boolean } | null>(
  null,
)
const pointers = new Map<number, { x: number; y: number }>()
let pinch: { x: number; y: number } | null = null

function toLogical(e: PointerEvent) {
  const r = canvas.value!.getBoundingClientRect()
  return { lx: (e.clientX - r.left) / scale.value, ly: (e.clientY - r.top) / scale.value }
}
/** Portée la plus proche verticalement, puis mesure selon x. */
function hitBox(lx: number, ly: number, onlyStaffOf?: MeasureBox): MeasureBox | null {
  let best: MeasureBox | null = null
  let bd = Infinity
  for (const b of boxes.value) {
    if (onlyStaffOf && (b.staff !== onlyStaffOf.staff || b.line !== onlyStaffOf.line)) continue
    const dy = Math.abs(b.top + STAFF_H / 2 - ly)
    const dx = lx < b.x0 ? b.x0 - lx : lx > b.x1 ? lx - b.x1 : 0
    const d = dy * 4 + dx // la ligne de portée compte d'abord
    if (d < bd) {
      bd = d
      best = b
    }
  }
  return best
}
/** Barre intermédiaire sous le pointeur (dans la hauteur du système). */
function barAt(lx: number, ly: number): { line: number; bar: number } | null {
  const tol = BAR_HIT_PX / scale.value
  for (let line = 0; line < lineGeo.value.length; line++) {
    const g = lineGeo.value[line]
    if (ly < g.top - LINE_SPACING || ly > g.bottom + LINE_SPACING) continue
    let best = -1
    let bd = tol
    g.bars.forEach((bx, k) => {
      const d = Math.abs(bx - lx)
      if (d <= bd) {
        bd = d
        best = k
      }
    })
    if (best >= 0) return { line, bar: best }
  }
  return null
}
/** Abscisse de l'aperçu : décalée à gauche du doigt. */
const previewX = (lx: number) => lx - PREVIEW_OFFSET_PX / scale.value

function onDown(e: PointerEvent) {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pointers.size > 1) {
    // deux doigts : on abandonne le geste et on fait défiler
    gesture.value = null
    preview.value = null
    barGuide.value = null
    pinch = avgPoint()
    return
  }
  const { lx, ly } = toLogical(e)
  // un menu de clé ouvert : toucher ailleurs le ferme, sans rien poser
  if (clefMenu.value) {
    clefMenu.value = null
    return
  }
  const clef = clefAt(lx, ly)
  if (clef) {
    clefMenu.value = { staff: clef.staff, x: LEFT, y: clef.top + STAFF_H + LINE_SPACING }
    return
  }
  const box = hitBox(lx, ly)
  const hit = box && hitElement(box.elems, lx, ly)
  // une note sous le doigt passe avant la barre (la 1re note d'une mesure est tout près de sa barre)
  const bar = hit ? null : barAt(lx, ly)
  if (bar) {
    canvas.value!.setPointerCapture(e.pointerId)
    gesture.value = { pointerId: e.pointerId, kind: 'bar', ...bar, startX: e.clientX, startY: e.clientY, lx, ly }
    return
  }
  if (!box) return
  canvas.value!.setPointerCapture(e.pointerId)
  if (hit) {
    gesture.value = { pointerId: e.pointerId, kind: 'element', box, id: hit.id, startX: e.clientX, startY: e.clientY, lx, ly }
  } else if (props.multi) {
    gesture.value = { pointerId: e.pointerId, kind: 'measure', box, startY: e.clientY, lx, ly }
  } else {
    const px = previewX(lx)
    const pbox = hitBox(px, box.top + STAFF_H / 2, box) ?? box // même portée, mesure sous l'aperçu
    gesture.value = { pointerId: e.pointerId, kind: 'place', box: pbox, startY: e.clientY, lx, ly }
    updatePreview(pbox, px, ly)
  }
}
function avgPoint() {
  const ps = [...pointers.values()]
  return { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length }
}
/** Accord (ou note seule) de la mesure dont l'abscisse est assez proche pour aimanter la note glissée. */
function snapTarget(box: MeasureBox, x: number, dragged: ElemBox): { x: number; head: string } | null {
  if (dragged.rest) return null
  let best: { x: number; head: string } | null = null
  for (const el of box.elems) {
    if (el.id === dragged.id || el.rest) continue
    const d = Math.abs(el.x - x)
    if (d <= SNAP_X && (!best || d < Math.abs(best.x - x))) best = { x: el.x, head: el.head }
  }
  return best
}
function updatePreview(box: MeasureBox, lx: number, ly: number) {
  const { step, cancelled } = resolveStep(stepAtY(ly, box.top))
  preview.value = {
    x: Math.max(box.x0 + 8, Math.min(box.x1 - 8, lx)),
    step,
    staff: box.staff,
    top: box.top,
    cancelled,
  }
}
function onMove(e: PointerEvent) {
  if (!pointers.has(e.pointerId)) {
    if (e.pointerType === 'mouse' && !gesture.value) {
      const { lx, ly } = toLogical(e)
      hoverBar.value = !!barAt(lx, ly)
      hoverClef.value = !hoverBar.value && !!clefAt(lx, ly)
    }
    return
  }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pinch && pointers.size > 1) {
    const p = avgPoint()
    root.value?.scrollBy({ top: pinch.y - p.y, left: pinch.x - p.x })
    pinch = p
    return
  }
  const g = gesture.value
  if (!g || g.pointerId !== e.pointerId) return
  const { lx, ly } = toLogical(e)
  if (g.kind === 'bar') {
    // on ne déplace la barre qu'au-delà d'un vrai glissement horizontal (un toucher ne change rien)
    if (!barGuide.value && Math.abs(e.clientX - (g.startX ?? e.clientX)) < BAR_DRAG_PX) return
    const geo = lineGeo.value[g.line!]
    const fractions = dragFractions(geo.bars, geo.start, geo.end, g.bar!, lx, MIN_MEASURE_W)
    barGuide.value = { line: g.line!, bar: g.bar!, fractions, x: barsFromFractions(fractions, geo.start, geo.end)[g.bar!] }
    return
  }
  if (!g.box) return
  if (g.kind === 'place') {
    const px = previewX(lx)
    const box = hitBox(px, g.box.top + STAFF_H / 2, g.box) ?? g.box // même portée, mesure sous l'aperçu
    g.box = box
    updatePreview(box, px, ly)
  } else if (
    g.kind === 'element' &&
    (Math.abs(e.clientY - g.startY) > DRAG_PX || Math.abs(e.clientX - (g.startX ?? e.clientX)) > DRAG_PX)
  ) {
    g.kind = 'drag'
  }
  if (g.kind === 'drag') {
    const el = g.box.elems.find((x) => x.id === g.id)
    if (!el) return
    // la note suit le doigt (en x et en y), dans la même portée de la même ligne
    const px = el.x + (lx - g.lx)
    const target = hitBox(px, g.box.top + STAFF_H / 2, g.box) ?? g.box
    const snap = snapTarget(target, px, el)
    g.target = target
    g.snap = snap
    if (el.rest) {
      preview.value = { x: Math.max(target.x0 + 8, Math.min(target.x1 - 8, px)), step: 4, staff: target.staff, top: target.top, cancelled: false, rest: true }
    } else {
      updatePreview(target, snap?.x ?? px, ly)
      if (preview.value) preview.value.snapped = !!snap
    }
  }
}
function onUp(e: PointerEvent) {
  pointers.delete(e.pointerId)
  if (pointers.size === 0) pinch = null
  const g = gesture.value
  if (!g || g.pointerId !== e.pointerId) return
  gesture.value = null
  if (g.kind === 'bar') {
    const guide = barGuide.value
    barGuide.value = null
    const geo = lineGeo.value[g.line!]
    if (guide && geo && Math.abs(guide.x - geo.bars[g.bar!]) > 1) emit('resizeLine', g.line!, guide.fractions)
    return
  }
  const p = preview.value
  preview.value = null
  if (!g.box) return
  const staff = props.score.staves[g.box.staff]
  if (g.kind === 'element' && g.id) emit('tapElement', g.id)
  else if (g.kind === 'measure') emit('tapMeasure', g.box.staff, g.box.measure)
  else if (p && !p.cancelled) {
    const pitch = pitchAtStep(staff.clef, staff.clefOctave ?? 0, p.step)
    if (g.kind === 'place') {
      // après le dernier élément (accord compris) situé à gauche de l'aperçu
      const index = g.box.elems.reduce((k, x) => (x.x < p.x ? Math.max(k, x.index + 1) : k), 0)
      emit('place', g.box.staff, g.box.measure, index, pitch)
    } else if (g.kind === 'drag' && g.id) {
      const box = g.target ?? g.box
      const target: MoveTarget = { staff: box.staff, measure: box.measure, pitch: p.rest ? null : pitch }
      if (g.snap) target.chordWith = g.snap.head
      else {
        const next = [...box.elems].sort((a, b) => a.x - b.x).find((x) => x.x > p.x && x.id !== g.id)
        target.beforeId = next?.head ?? null
      }
      emit('moveNote', g.id, target)
    }
  }
}
function onCancel(e: PointerEvent) {
  pointers.delete(e.pointerId)
  if (gesture.value?.pointerId === e.pointerId) {
    gesture.value = null
    preview.value = null
    barGuide.value = null
  }
}

const guideView = computed(() => {
  const g = barGuide.value
  const geo = g && lineGeo.value[g.line]
  if (!g || !geo) return null
  const s = scale.value
  return { left: g.x * s, top: (geo.top - LINE_SPACING) * s, height: (geo.bottom - geo.top + 2 * LINE_SPACING) * s }
})

const previewView = computed(() => {
  const p = preview.value
  if (!p) return null
  const s = scale.value
  const staff = props.score.staves[p.staff]
  const pitch = withKey(pitchAtStep(staff.clef, staff.clefOctave ?? 0, p.step), props.score.keySignature)
  const ledgers = ledgerSteps(p.step)
  return {
    x: p.x * s,
    y: (p.top + (p.step * LINE_SPACING) / 2) * s,
    ledgers: ledgers.map((k) => (p.top + (k * LINE_SPACING) / 2) * s),
    label: p.rest
      ? 'silence'
      : `${SOLFEGE[pitch.step]}${pitch.alter === 1 ? '♯' : pitch.alter === -1 ? '♭' : ''}${pitch.octave}${p.snapped ? ' · accord' : ''}`,
    cancelled: p.cancelled,
    s,
  }
})

/** Fait défiler pour montrer l'élément `id`. */
function ensureVisible(id: string) {
  const sc = root.value
  if (!sc) return
  for (const b of boxes.value) {
    const el = b.elems.find((x) => x.id === id)
    if (!el) continue
    const y0 = (b.top - 2 * LINE_SPACING) * scale.value
    const y1 = (b.top + STAFF_H + 2 * LINE_SPACING) * scale.value
    const x = el.x * scale.value
    const to: ScrollToOptions = { behavior: 'smooth' }
    if (y0 < sc.scrollTop || y1 > sc.scrollTop + sc.clientHeight) to.top = Math.max(0, y0 - sc.clientHeight * 0.25)
    if (x < sc.scrollLeft + 40 || x > sc.scrollLeft + sc.clientWidth - 40) to.left = Math.max(0, x - sc.clientWidth / 2)
    if (to.top != null || to.left != null) sc.scrollTo(to)
    return
  }
}
/** Mesure (index) de la note `id`, utile à l'appelant. */
function scrollToTop() {
  root.value?.scrollTo({ top: 0, behavior: 'smooth' })
}
function scrollToBottom() {
  nextTick(() => root.value?.scrollTo({ top: root.value.scrollHeight, behavior: 'smooth' }))
}

// --- cycle de vie ------------------------------------------------------------------------------
let ro: ResizeObserver | undefined
let raf = 0
function scheduleDraw() {
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(draw)
}
onMounted(() => {
  ro = new ResizeObserver(([entry]) => {
    const w = Math.floor(entry.contentRect.width)
    const h = Math.floor(entry.contentRect.height)
    if (w !== viewW.value || h !== viewH.value) {
      viewW.value = w
      viewH.value = h
      scheduleDraw()
    }
  })
  ro.observe(root.value!)
})
onBeforeUnmount(() => {
  ro?.disconnect()
  cancelAnimationFrame(raf)
})
watch(
  () => [
    props.score.staves,
    props.score.timeSignature,
    props.score.measureCount,
    props.score.keySignature,
    props.score.lineWidths,
    props.focusStaff,
    props.zoom,
    colors.value,
  ],
  () => nextTick(draw),
  { deep: true },
)
watch(() => [props.playingIds, props.selectedIds], applyClasses, { deep: true })

defineExpose({ ensureVisible, scrollToTop, scrollToBottom })
</script>

<template>
  <div ref="root" class="page-view" :class="{ zoomed: zoom > 1 }">
    <div class="page" :style="{ height: `${pageH}px`, width: zoom > 1 ? `${pageW}px` : undefined }">
      <div
        v-for="o in overlays"
        :key="o.key"
        class="over"
        :style="{ left: `${o.left}px`, width: `${o.width}px`, top: `${o.top}px`, height: `${o.height}px` }"
        aria-hidden="true"
      />
      <div
        ref="canvas"
        class="canvas"
        :class="{ multi, 'on-bar': hoverBar || !!barGuide, 'on-clef': hoverClef }"
        @pointerdown="onDown"
        @pointermove="onMove"
        @pointerup="onUp"
        @pointercancel="onCancel"
        @lostpointercapture="onCancel"
      />
      <!-- gouttière : on peut y faire défiler au doigt -->
      <div class="gutter" :style="{ width: `${LEFT * scale}px` }">
        <button
          v-for="t in nameTags"
          :key="t.key"
          type="button"
          class="name mono"
          :class="{ muted: t.muted, focused: focusStaff === t.staff }"
          :style="{ top: `${t.top}px` }"
          :aria-label="focusStaff === t.staff ? 'Revoir toutes les portées' : `Zoomer sur la portée ${t.text}`"
          :title="focusStaff === t.staff ? 'Revoir toutes les portées' : 'Zoomer sur cette portée'"
          @click="emit('focusStaff', t.staff)"
        >
          {{ t.text }}<v-icon v-if="focusStaff !== t.staff && !tiny" :icon="mdiMagnifyPlusOutline" size="11" />
        </button>
      </div>
      <button
        v-for="(l, i) in lineTops"
        :key="`add-${i}`"
        type="button"
        class="line-btn line-add"
        :style="{ top: `${l.top + 2}px` }"
        :aria-label="i === 0 ? 'Ajouter 4 mesures au début' : `Insérer 4 mesures avant la ligne ${i + 1}`"
        :title="i === 0 ? 'Ajouter 4 mesures au début' : `Insérer 4 mesures avant la ligne ${i + 1}`"
        @click="emit('addLine', i)"
      >
        <v-icon :icon="mdiPlus" size="16" />
      </button>
      <button
        v-for="(l, i) in lineTops"
        v-show="lineTops.length > 1"
        :key="i"
        type="button"
        class="line-btn line-del"
        :style="{ top: `${l.top + 30}px` }"
        :aria-label="`Supprimer la ligne ${i + 1}`"
        :title="`Supprimer la ligne ${i + 1}`"
        @click="emit('removeLine', i)"
      >
        <v-icon :icon="mdiClose" size="16" />
      </button>
      <div
        v-if="clefMenu"
        class="clef-menu card"
        role="menu"
        :aria-label="`Clé de la portée ${names[clefMenu.staff]}`"
        :style="{ left: `${clefMenu.x * scale}px`, top: `${clefMenu.y * scale}px` }"
        @keydown.esc="clefMenu = null"
      >
        <button
          v-for="c in CLEF_CHOICES"
          :key="c.value"
          type="button"
          role="menuitemradio"
          class="clef-choice"
          :class="{ on: score.staves[clefMenu.staff]?.clef === c.value }"
          :aria-checked="score.staves[clefMenu.staff]?.clef === c.value"
          @click="chooseClef(c.value)"
        >
          <span class="glyph" aria-hidden="true">{{ c.glyph }}</span>{{ c.label }}
        </button>
      </div>
      <div
        v-if="guideView"
        class="bar-guide"
        :style="{ left: `${guideView.left}px`, top: `${guideView.top}px`, height: `${guideView.height}px` }"
        aria-hidden="true"
      />
      <PlacePreview
        v-if="previewView"
        :x="previewView.x"
        :y="previewView.y"
        :ledgers="previewView.ledgers"
        :scale="previewView.s"
        :label="previewView.label"
        :cancelled="previewView.cancelled"
      />
    </div>
    <div class="add-row" :style="{ width: `${viewW}px` }">
      <button type="button" class="bos-btn small add" @click="emit('addLine', lineTops.length); scrollToBottom()">
        <v-icon :icon="mdiPlus" size="18" /> Ajouter 4 mesures
      </button>
      <button type="button" class="bos-btn small add" :disabled="staffLimit" @click="emit('addStaff')">
        <v-icon :icon="mdiPlus" size="18" /> Ajouter une voix
      </button>
    </div>
  </div>
</template>

<style scoped>
.page-view {
  position: relative; width: 100%; height: 100%; overflow-y: auto; overflow-x: hidden;
  overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
}
.page-view.zoomed { overflow-x: auto; }
.page { position: relative; }
.canvas { position: absolute; inset: 0; cursor: crosshair; touch-action: none; user-select: none; -webkit-user-select: none; }
.canvas.multi { cursor: pointer; }
.canvas.on-bar { cursor: col-resize; }
.canvas.on-clef { cursor: pointer; }
.clef-menu {
  position: absolute; z-index: 4; display: flex; flex-direction: column; gap: 2px; padding: 4px; min-width: 150px;
  border: 2px solid var(--ink); box-shadow: 0 3px 0 var(--ink); border-radius: 12px;
}
.clef-choice {
  display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 10px; border: 0; border-radius: 9px;
  background: transparent; color: var(--ink); font: inherit; font-weight: 600; cursor: pointer; text-align: left;
}
.clef-choice:hover { background: var(--paper-2); }
.clef-choice.on { background: var(--ink); color: var(--paper); }
.clef-choice .glyph { font-size: 1.5rem; line-height: 1; width: 1.1em; text-align: center; }
.bar-guide {
  position: absolute; width: 3px; transform: translateX(-50%); background: var(--accent); border-radius: 2px;
  pointer-events: none; z-index: 2; box-shadow: 0 0 0 3px rgba(var(--v-theme-primary), 0.18);
}
.canvas :deep(svg) { display: block; overflow: visible; }
.canvas :deep(.is-selected path),
.canvas :deep(.is-selected rect) { fill: var(--accent); stroke: var(--accent); }
.canvas :deep(.is-playing path),
.canvas :deep(.is-playing rect) { fill: var(--good); stroke: var(--good); }
.over {
  position: absolute; background: rgba(var(--v-theme-error), 0.16); border: 2px solid rgba(var(--v-theme-error), 0.7);
  border-radius: 6px; pointer-events: none;
}
.gutter { position: absolute; left: 0; top: 0; bottom: 0; touch-action: pan-x pan-y; z-index: 1; }
.name {
  position: absolute; left: 2px; transform: translateY(-50%); white-space: nowrap; cursor: pointer;
  display: inline-flex; align-items: center; gap: 2px; font: inherit; font-family: var(--mono);
  font-size: 0.66rem; font-weight: 700; padding: 3px 6px; border-radius: 999px;
  background: var(--card); color: var(--ink-2); border: 1.5px solid var(--line); touch-action: manipulation;
}
.name:hover { color: var(--ink); border-color: var(--ink-2); }
.name.focused { background: var(--accent); color: #fff; border-color: var(--accent); }
.name.muted { text-decoration: line-through; opacity: 0.6; }
.line-btn {
  position: absolute; right: 2px; width: 26px; height: 26px; border-radius: 8px; border: 0; z-index: 1;
  background: transparent; color: var(--ink-2); display: grid; place-items: center; cursor: pointer; opacity: 0.6;
}
.line-btn:hover { opacity: 1; background: var(--paper-2); }
.line-del:hover { color: var(--bad); }
.line-add:hover { color: var(--accent); }
.add-row { position: sticky; left: 0; display: flex; justify-content: center; flex-wrap: wrap; gap: 10px; padding: 8px 0 14px; }
.add { text-decoration: none; }
</style>
