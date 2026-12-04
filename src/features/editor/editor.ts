/**
 * Logique de l'éditeur v2, indépendante du rendu.
 * Mesures explicites ; on pose des points (hauteur sans rythme), puis on leur donne une durée.
 * La sélection est une liste d'ids de notes ; le premier est l'élément « principal ».
 */
import { computed, ref, type Ref } from 'vue'
import {
  chordGroups,
  diatonicIndex,
  fromDiatonicIndex,
  keyAlter,
  LINE_MEASURES,
  normalizeChords,
  rekeyPitch,
  withKey,
  STEPS,
  type Alter,
  type Clef,
  type Duration,
  type Note,
  type Pitch,
  type Score,
  type Staff,
  type Step,
} from '@/music/model'
import type { MoveTarget } from '@/music/render/moveTarget'
import { uid } from './templates'

export type { MoveTarget }

/** Nombre maximum de voix (portées) d'une partition. */
export const MAX_STAVES = 8


export interface Loc {
  staff: number
  measure: number
  index: number
  note: Note
}

/** Note de référence d'une portée vide : la ligne du milieu. */
export function centerIndex(staff: Staff): number {
  const base = staff.clef === 'bass' ? 3 * 7 + 1 /* D3 */ : 4 * 7 + 6 /* B4 */
  return base + (staff.clefOctave ?? 0) * 7
}

/** Octave la plus proche de la référence pour un degré donné. */
export function nearestIndex(step: Step, refIndex: number): number {
  const s = STEPS.indexOf(step)
  return Math.round((refIndex - s) / 7) * 7 + s
}

const HISTORY_MAX = 200

export function createScoreEditor(score: Ref<Score>) {
  const selectedIds = ref<string[]>([])
  const multi = ref(false)
  const duration = ref<Duration>('q')
  const dotted = ref(false)
  /** « Vérifier le rythme » : signale en rouge les mesures fausses, ne modifie rien. */
  const checkRhythm = ref(false)
  const undoStack: string[] = []
  const redoStack: string[] = []
  const historyVersion = ref(0)

  const measuresOf = (si: number): Note[][] => score.value.staves[si]?.voices[0]?.measures ?? []

  function locate(id: string): Loc | null {
    const staves = score.value.staves
    for (let s = 0; s < staves.length; s++) {
      const ms = measuresOf(s)
      for (let m = 0; m < ms.length; m++) {
        const index = ms[m].findIndex((n) => n.id === id)
        if (index >= 0) return { staff: s, measure: m, index, note: ms[m][index] }
      }
    }
    return null
  }
  const primary = computed<Loc | null>(() => (selectedIds.value[0] ? locate(selectedIds.value[0]) : null))
  const selectedNotes = () => selectedIds.value.map(locate).filter((l): l is Loc => !!l)

  // --- historique -----------------------------------------------------------------------
  const state = () =>
    JSON.stringify({
      staves: score.value.staves,
      measureCount: score.value.measureCount,
      timeSignature: score.value.timeSignature,
      keySignature: score.value.keySignature ?? null,
      lineWidths: score.value.lineWidths ?? null,
      selectedIds: selectedIds.value,
    })
  function snapshot(prev = state()) {
    undoStack.push(prev)
    if (undoStack.length > HISTORY_MAX) undoStack.shift()
    redoStack.length = 0
    historyVersion.value++
  }
  /** Applique `fn` ; n'entre dans l'historique que si quelque chose a changé. */
  function commit(fn: () => void) {
    const prev = state()
    fn()
    if (state() !== prev) snapshot(prev)
  }
  function restore(raw: string) {
    const s = JSON.parse(raw)
    score.value.staves = s.staves
    score.value.measureCount = s.measureCount
    score.value.timeSignature = s.timeSignature
    if (s.keySignature == null) delete score.value.keySignature
    else score.value.keySignature = s.keySignature
    if (s.lineWidths == null) delete score.value.lineWidths
    else score.value.lineWidths = s.lineWidths
    selectedIds.value = s.selectedIds
  }
  function undo() {
    const s = undoStack.pop()
    if (!s) return
    redoStack.push(state())
    restore(s)
    historyVersion.value++
  }
  function redo() {
    const s = redoStack.pop()
    if (!s) return
    undoStack.push(state())
    restore(s)
    historyVersion.value++
  }
  const canUndo = computed(() => (historyVersion.value, undoStack.length > 0))
  const canRedo = computed(() => (historyVersion.value, redoStack.length > 0))

  // --- parcours d'une portée ----------------------------------------------------------------
  function flat(staff: number): Loc[] {
    const out: Loc[] = []
    measuresOf(staff).forEach((m, measure) => m.forEach((note, index) => out.push({ staff, measure, index, note })))
    return out
  }
  function neighbour(loc: Loc, delta: number): Loc | null {
    const list = flat(loc.staff)
    const k = list.findIndex((l) => l.note.id === loc.note.id)
    return list[k + delta] ?? null
  }

  /** Indices [début, fin) du groupe d'accord de la note. */
  function groupOf(loc: Loc): [number, number] {
    const m = measuresOf(loc.staff)[loc.measure]
    return chordGroups(m).find(([a, b]) => loc.index >= a && loc.index < b) ?? [loc.index, loc.index + 1]
  }
  /** Notes sélectionnées étendues à leurs accords entiers (têtes en premier). */
  function selectedGroups(): Loc[] {
    const seen = new Set<string>()
    const out: Loc[] = []
    for (const l of selectedNotes()) {
      const [a, b] = groupOf(l)
      const m = measuresOf(l.staff)[l.measure]
      for (let i = a; i < b; i++) {
        if (seen.has(m[i].id)) continue
        seen.add(m[i].id)
        out.push({ staff: l.staff, measure: l.measure, index: i, note: m[i] })
      }
    }
    return out
  }
  /** Première note du groupe suivant (après l'accord de `loc`), toutes mesures confondues. */
  function nextGroup(loc: Loc): Loc | null {
    const [, b] = groupOf(loc)
    return neighbour({ ...loc, index: b - 1, note: measuresOf(loc.staff)[loc.measure][b - 1] }, 1)
  }
  /** Avant de retirer la note `index` : si c'est une tête d'accord, la note suivante devient la tête. */
  function detachAt(m: Note[], index: number) {
    if (m[index + 1]?.chord && !m[index].chord) delete m[index + 1].chord
  }

  // --- sélection ----------------------------------------------------------------------------
  function selectOnly(id: string | null) {
    selectedIds.value = id ? [id] : []
    syncPalette()
  }
  function syncPalette() {
    const n = primary.value?.note
    if (!n || n.point) return
    duration.value = n.duration
    dotted.value = !!n.dots
  }
  function tapElement(id: string) {
    if (!multi.value) return selectOnly(id)
    const has = selectedIds.value.includes(id)
    selectedIds.value = has ? selectedIds.value.filter((x) => x !== id) : [...selectedIds.value, id]
  }
  function selectMeasure(staff: number, measure: number) {
    const ids = (measuresOf(staff)[measure] ?? []).map((n) => n.id)
    selectedIds.value = multi.value ? [...new Set([...selectedIds.value, ...ids])] : ids
  }
  function clearSelection() {
    selectedIds.value = []
  }

  // --- saisie -------------------------------------------------------------------------------
  const key = () => score.value.keySignature ?? 0
  /** Une hauteur venue du toucher ou du clavier (naturelle) prend l'altération de l'armure. */
  const keyed = (p: Pitch): Pitch => (p.alter == null ? withKey(p, key()) : { ...p })
  function newPoint(pitch: Pitch): Note {
    return { id: uid('n'), pitch: keyed(pitch), duration: 'q', point: true }
  }
  function placePoint(staff: number, measure: number, index: number, pitch: Pitch): Note {
    snapshot()
    const m = measuresOf(staff)[measure]
    const note = newPoint(pitch)
    m.splice(Math.max(0, Math.min(m.length, index)), 0, note)
    selectedIds.value = [note.id]
    return note
  }

  function insertPointAfterSelection(step: Step): Note {
    const p = primary.value
    let ref: number
    let at: { staff: number; measure: number; index: number }
    if (p) {
      at = { staff: p.staff, measure: p.measure, index: groupOf(p)[1] } // après tout l'accord
      let back: Loc | null = p
      while (back && !back.note.pitch) back = neighbour(back, -1)
      ref = back?.note.pitch ? diatonicIndex(back.note.pitch) : centerIndex(score.value.staves[p.staff])
    } else {
      at = { staff: 0, measure: 0, index: 0 }
      ref = centerIndex(score.value.staves[0])
    }
    return placePoint(at.staff, at.measure, at.index, fromDiatonicIndex(nearestIndex(step, ref)))
  }

  /** Le rythme s'applique à tout l'accord ; avec une seule note (ou un seul accord), on passe au suivant. */
  function applyRhythm(fn: (n: Note) => void) {
    const sel = selectedGroups()
    if (!sel.length) return
    const single = new Set(sel.map((l) => `${l.staff}:${l.measure}:${groupOf(l)[0]}`)).size === 1
    snapshot()
    sel.forEach((l) => fn(l.note))
    normalizeTouched(sel)
    if (single) {
      const next = nextGroup(sel[0])
      if (next) selectedIds.value = [next.note.id]
      dotted.value = false // le point de durée ne vaut que pour une note
    }
  }
  function normalizeTouched(locs: { staff: number; measure: number }[]) {
    const done = new Set<string>()
    for (const l of locs) {
      const k = `${l.staff}:${l.measure}`
      if (done.has(k)) continue
      done.add(k)
      const m = measuresOf(l.staff)[l.measure]
      if (m) normalizeChords(m)
    }
  }
  const setNoteDuration = (n: Note) => {
    n.duration = duration.value
    if (dotted.value) n.dots = 1
    else delete n.dots
    delete n.point
  }
  function setDuration(d: Duration) {
    duration.value = d
    applyRhythm(setNoteDuration)
  }
  function toggleDot() {
    dotted.value = !dotted.value
    const sel = selectedGroups()
    if (!sel.length) return
    snapshot()
    sel.forEach((l) => setNoteDuration(l.note)) // le point modifie la note, sans avancer
    normalizeTouched(sel)
  }
  /** Un accord devient un seul silence (ses autres notes disparaissent). */
  function toRest() {
    const sel = selectedGroups()
    if (!sel.length) return
    const members = new Set(sel.filter((l) => l.note.chord).map((l) => l.note.id))
    if (members.size) {
      const kept = sel.filter((l) => !l.note.chord).map((l) => l.note.id)
      selectedIds.value = [...new Set([...kept, ...selectedIds.value.filter((id) => !members.has(id))])]
      if (!selectedIds.value.length) selectedIds.value = kept
    }
    applyRhythm((n) => {
      n.pitch = null
      if (n.point) {
        n.duration = 'q' // un point sans rythme devient un soupir
        delete n.dots
        delete n.point
      }
    })
    if (members.size) {
      score.value.staves.forEach((_, si) =>
        measuresOf(si).forEach((m) => {
          for (let k = m.length - 1; k >= 0; k--) if (members.has(m[k].id)) m.splice(k, 1)
        }),
      )
    }
  }

  function editPitches(fn: (p: Pitch) => Pitch) {
    const sel = selectedNotes().filter((l) => l.note.pitch)
    if (!sel.length) return
    snapshot()
    sel.forEach((l) => (l.note.pitch = fn(l.note.pitch!)))
  }
  const make = (step: Step, octave: number, alter: number): Pitch => (alter ? { step, octave, alter: alter as Alter } : { step, octave })
  /** Une note qui suit l'armure la suit encore ; une altération hors armure est conservée. */
  function transpose(degrees: number) {
    editPitches((p) => {
      const q = fromDiatonicIndex(diatonicIndex(p) + degrees)
      const followed = (p.alter ?? 0) === keyAlter(key(), p.step)
      return make(q.step, q.octave, followed ? keyAlter(key(), q.step) : (p.alter ?? 0))
    })
  }
  /** ♮ (0) force le naturel ; ♯/♭ basculent : si toute la sélection l'a déjà, retour à l'armure. */
  function setAlter(alter: Alter) {
    const sel = selectedNotes().filter((l) => l.note.pitch)
    const allSame = alter !== 0 && sel.every((l) => (l.note.pitch!.alter ?? 0) === alter)
    editPitches(({ step, octave }) => make(step, octave, allSame ? keyAlter(key(), step) : alter))
  }
  function setPitch(id: string, pitch: Pitch) {
    const l = locate(id)
    if (!l) return
    snapshot()
    const wasRest = !l.note.pitch
    l.note.pitch = withKey(pitch, key())
    if (wasRest) delete l.note.point
  }

  function removeSelected() {
    const sel = selectedNotes()
    if (!sel.length) return
    const p = primary.value!
    const prev = neighbour(p, -1)
    snapshot()
    const ids = new Set(sel.map((l) => l.note.id))
    score.value.staves.forEach((_, si) =>
      measuresOf(si).forEach((m) => {
        for (let k = m.length - 1; k >= 0; k--)
          if (ids.has(m[k].id)) {
            detachAt(m, k)
            m.splice(k, 1)
          }
      }),
    )
    selectedIds.value = prev && !ids.has(prev.note.id) ? [prev.note.id] : []
  }

  /**
   * Déplace une note glissée : dans un accord (aimantée sur une autre note), ou seule avant `beforeId`.
   * Une note d'accord glissée ailleurs s'en décroche ; une tête d'accord laisse la note suivante prendre sa place.
   */
  function moveNote(id: string, to: MoveTarget) {
    const from = locate(id)
    const dest = measuresOf(to.staff)[to.measure]
    if (!from || !dest) return
    commit(() => {
      const src = measuresOf(from.staff)[from.measure]
      const note = src[from.index]
      let beforeId = to.beforeId ?? null
      if (beforeId === id) beforeId = src[from.index + 1]?.id ?? null
      detachAt(src, from.index)
      src.splice(from.index, 1)
      if (note.pitch && to.pitch) note.pitch = keyed(to.pitch)
      delete note.chord
      const anchor = to.chordWith && to.chordWith !== id ? dest.findIndex((n) => n.id === to.chordWith) : -1
      if (anchor >= 0 && note.pitch && dest[anchor].pitch) {
        const [, end] = chordGroups(dest).find(([a, b]) => anchor >= a && anchor < b)!
        note.chord = true
        dest.splice(end, 0, note)
      } else {
        const at = beforeId ? dest.findIndex((n) => n.id === beforeId) : -1
        let index = at >= 0 ? at : dest.length
        while (dest[index]?.chord) index++ // jamais au milieu d'un accord
        dest.splice(index, 0, note)
      }
      normalizeChords(src)
      normalizeChords(dest)
      selectedIds.value = [id]
    })
  }

  // --- voix (portées) --------------------------------------------------------------------------
  /** Ajoute une portée vide (lue en même temps que les autres) ; même instrument que la première. */
  function addStaff(clef: Clef = 'treble') {
    const staves = score.value.staves
    if (staves.length >= MAX_STAVES) return
    snapshot()
    const used = new Set(staves.map((s) => s.name))
    let k = staves.length + 1
    while (used.has(`Voix ${k}`)) k++
    staves.push({
      id: uid('s'),
      name: `Voix ${k}`,
      clef,
      program: staves[0]?.program ?? 0,
      voices: [
        { id: uid('v'), notes: [], measures: Array.from({ length: score.value.measureCount ?? LINE_MEASURES }, () => []) },
      ],
    })
  }
  function removeStaff(index: number) {
    const staves = score.value.staves
    if (staves.length <= 1 || !staves[index]) return
    snapshot()
    const removed = new Set(measuresOf(index).flatMap((m) => m.map((n) => n.id)))
    staves.splice(index, 1)
    selectedIds.value = selectedIds.value.filter((id) => !removed.has(id))
  }
  /** Change la clé d'une portée ; les hauteurs (réelles) ne bougent pas. */
  function setStaffClef(index: number, clef: Clef) {
    const st = score.value.staves[index]
    if (!st || (st.clef === clef && !st.clefOctave)) return
    snapshot()
    st.clef = clef
    delete st.clefOctave
  }

  // --- lignes / chiffrage --------------------------------------------------------------------
  const lineCount = () => Math.ceil((score.value.measureCount ?? 0) / LINE_MEASURES)
  /** Largeurs alignées sur le nombre de lignes (null = égales). */
  function widths(): (number[] | null)[] {
    const w = [...(score.value.lineWidths ?? [])]
    while (w.length < lineCount()) w.push(null)
    return w.slice(0, lineCount())
  }
  /** Insère 4 mesures vides à toutes les voix avant la ligne `at` (par défaut : à la fin). */
  function addLine(at?: number) {
    const lines = lineCount()
    const line = Math.max(0, Math.min(lines, at ?? lines))
    snapshot()
    const w = widths()
    score.value.staves.forEach((_, si) => {
      const empty = Array.from({ length: LINE_MEASURES }, () => [] as Note[])
      measuresOf(si).splice(line * LINE_MEASURES, 0, ...empty)
    })
    w.splice(line, 0, null)
    score.value.measureCount = (score.value.measureCount ?? 0) + LINE_MEASURES
    score.value.lineWidths = w
  }
  /** Largeurs des 4 mesures de la ligne (normalisées, somme 1). Ignore une saisie invalide. */
  function setLineWidths(line: number, fractions: number[]) {
    if (line < 0 || line >= lineCount() || fractions.length !== LINE_MEASURES) return
    if (fractions.some((f) => !Number.isFinite(f) || f < 0)) return
    const sum = fractions.reduce((a, b) => a + b, 0)
    if (!(sum > 0)) return
    snapshot()
    const w = widths()
    w[line] = fractions.map((f) => f / sum)
    score.value.lineWidths = w
  }
  function setKeySignature(k: number) {
    const to = Math.max(-4, Math.min(4, Math.round(k)))
    const from = key()
    if (to === from) return
    snapshot()
    score.value.staves.forEach((_, si) =>
      measuresOf(si).forEach((m) =>
        m.forEach((n) => {
          if (n.pitch) n.pitch = rekeyPitch(n.pitch, from, to)
        }),
      ),
    )
    score.value.keySignature = to
  }
  function removeLine(line: number) {
    const count = score.value.measureCount ?? 0
    if (count <= LINE_MEASURES) return
    snapshot()
    const w = widths()
    w.splice(line, 1)
    const removed = new Set<string>()
    score.value.staves.forEach((_, si) =>
      measuresOf(si)
        .splice(line * LINE_MEASURES, LINE_MEASURES)
        .forEach((m) => m.forEach((n) => removed.add(n.id))),
    )
    score.value.measureCount = count - LINE_MEASURES
    score.value.lineWidths = w
    selectedIds.value = selectedIds.value.filter((id) => !removed.has(id))
  }
  function setTimeSignature(ts: [number, number]) {
    snapshot()
    score.value.timeSignature = [ts[0], ts[1]]
  }

  // --- navigation ---------------------------------------------------------------------------
  function move(delta: number) {
    const p = primary.value
    if (!p) {
      const first = flat(0)[0]
      if (first) selectOnly(first.note.id)
      return
    }
    const n = neighbour(p, delta)
    if (n) selectOnly(n.note.id)
  }
  /** Élément de la portée voisine qui commence au même endroit (même mesure, même rang ou le dernier avant). */
  function moveStaff(delta: number) {
    const p = primary.value
    if (!p) return
    const target = p.staff + delta
    if (target < 0 || target >= score.value.staves.length) return
    const ms = measuresOf(target)
    for (let m = p.measure; m >= 0; m--) {
      const list = ms[m] ?? []
      if (!list.length) continue
      const idx = m === p.measure ? Math.min(p.index, list.length - 1) : list.length - 1
      return selectOnly(list[idx].id)
    }
    const first = flat(target)[0]
    if (first) selectOnly(first.note.id)
  }

  return {
    selectedIds,
    multi,
    duration,
    dotted,
    checkRhythm,
    primary,
    canUndo,
    canRedo,
    locate,
    placePoint,
    insertPointAfterSelection,
    tapElement,
    selectMeasure,
    clearSelection,
    setDuration,
    toggleDot,
    toRest,
    setAlter,
    transpose,
    setPitch,
    removeSelected,
    moveNote,
    addStaff,
    removeStaff,
    setStaffClef,
    addLine,
    removeLine,
    setLineWidths,
    setKeySignature,
    setTimeSignature,
    move,
    moveStaff,
    undo,
    redo,
  }
}

export type ScoreEditor = ReturnType<typeof createScoreEditor>
