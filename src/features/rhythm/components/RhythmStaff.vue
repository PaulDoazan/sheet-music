<script setup lang="ts">
/**
 * Portée d'un exercice de rythme (VexFlow) : clé, chiffrage, barres de mesure, ligatures et points.
 * Une ligne si la place le permet, sinon deux. Couleur et étiquette par événement, curseur sur l'événement joué.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useTheme } from 'vuetify'
import { Barline, Beam, Dot, Formatter, Fraction, Renderer, Stave, StaveNote, Voice as VexVoice } from 'vexflow/bravura'
import { pitchToVexKey } from '@/music/model'
import { LINE_SPACING } from '@/music/render/layout'
import type { RhythmEvent, RhythmExercise } from '../generator'

export type EventStyle = 'default' | 'current' | 'correct' | 'wrong'

const props = withDefaults(
  defineProps<{
    exercise: RhythmExercise
    styles?: Record<string, EventStyle>
    labels?: Record<string, string>
    /** Événement en cours de relecture (curseur). */
    cursorId?: string | null
    maxScale?: number
    /** Sans place pour les étiquettes (aperçus). */
    compact?: boolean
  }>(),
  { styles: () => ({}), labels: () => ({}), cursorId: null, maxScale: 2.2, compact: false },
)

const root = ref<HTMLDivElement>()
const canvas = ref<HTMLDivElement>()
const size = ref({ w: 0, h: 0 })
const theme = useTheme()

interface EventLayout {
  x: number
  top: number
  bottom: number
}
const layout = ref<Record<string, EventLayout>>({})
const scale = ref(1)
const offsetY = ref(0)

const colors = computed(() => {
  const c = theme.global.current.value.colors
  return { ink: c.ink as string, good: c.success, bad: c.error, accent: c.primary }
})

const LEFT = 4
const RIGHT = 6
const STAFF_H = 4 * LINE_SPACING
/** Place au-dessus / au-dessous d'une portée, en unités VexFlow. */
const above = () => 2.6 * LINE_SPACING
const below = () => (props.compact ? 2.2 : 4.6) * LINE_SPACING
/** Largeur minimale d'une mesure : de quoi loger ses notes sans chevauchement. */
const minMeasureW = (count: number) => Math.max(70, 26 * count + 24)

const restKey = (clef: string, d: string) =>
  d === 'w' ? (clef === 'bass' ? 'f/3' : 'd/5') : clef === 'bass' ? 'd/3' : 'b/4'

function colorOf(style: EventStyle | undefined): string {
  const c = colors.value
  return style === 'correct' ? c.good : style === 'wrong' ? c.bad : style === 'current' ? c.accent : c.ink
}

function draw() {
  const el = canvas.value
  const { w, h } = size.value
  if (!el || w < 40 || h < 30) return
  el.innerHTML = ''
  const ex = props.exercise
  const clef = ex.clef
  const byMeasure: RhythmEvent[][] = Array.from({ length: ex.measures }, () => [])
  for (const e of ex.events) byMeasure[e.measure]?.push(e)
  const densest = Math.max(1, ...byMeasure.map((m) => m.length))
  const sysH = above() + STAFF_H + below()

  // en-tête (clé + chiffrage) : largeur mesurée sur une portée d'essai
  const probe = new Stave(0, 0, 200).addClef(clef).addTimeSignature(`${ex.beats}/4`)
  const header = probe.getNoteStartX() - probe.getX() + 4

  // nombre de lignes : celui qui donne la plus grande échelle, en hauteur comme en largeur
  // (chaque mesure garde sa largeur minimale) ; à échelle égale, le moins de lignes
  let lines = 1
  let s = 0
  for (let n = 1; n <= ex.measures; n++) {
    const per = Math.ceil(ex.measures / n)
    if (n > 1 && per === Math.ceil(ex.measures / (n - 1))) continue
    const sn = Math.min(props.maxScale, h / (n * sysH), w / (LEFT + RIGHT + header + per * minMeasureW(densest)))
    if (sn > s + 1e-3) {
      s = sn
      lines = n
    }
  }
  const perLine = Math.ceil(ex.measures / lines)
  const logicalW = w / s
  const logicalH = lines * sysH
  const measureW = (logicalW - LEFT - RIGHT - header) / perLine
  scale.value = s
  offsetY.value = Math.max(0, (h - logicalH * s) / 2)

  const renderer = new Renderer(el, Renderer.Backends.SVG)
  renderer.resize(w, logicalH * s)
  const ctx = renderer.getContext()
  el.querySelector('svg')!.setAttribute('viewBox', `0 0 ${logicalW} ${logicalH}`)
  ctx.setFillStyle(colors.value.ink)
  ctx.setStrokeStyle(colors.value.ink)

  const out: Record<string, EventLayout> = {}
  for (let li = 0; li < lines; li++) {
    const top = li * sysH + above()
    let x = LEFT
    const first = li * perLine
    const last = Math.min(ex.measures, first + perLine)
    for (let mi = first; mi < last; mi++) {
      // la 1re mesure de chaque ligne porte l'en-tête : les barres restent alignées d'une ligne à l'autre
      const st = new Stave(x, top, measureW + (mi === first ? header : 0), {
        space_above_staff_ln: 0,
        space_below_staff_ln: 0,
      })
      if (mi === first) st.addClef(clef)
      if (mi === 0) st.addTimeSignature(`${ex.beats}/4`)
      if (mi === ex.measures - 1) st.setEndBarType(Barline.type.END)
      st.setContext(ctx).draw()
      x += st.getWidth()

      const events = byMeasure[mi]
      const notes = events.map((e) => {
        const c = colorOf(props.styles[e.id])
        const sn = e.rest
          ? new StaveNote({ clef, keys: [restKey(clef, e.duration)], duration: `${e.duration}r`, dots: e.dots })
          : new StaveNote({ clef, keys: [pitchToVexKey(e.pitch!)], duration: e.duration, dots: e.dots, auto_stem: true })
        if (e.dots) Dot.buildAndAttach([sn], { all: true })
        if (e.rest && e.duration === 'w') sn.setCenterAlignment(true)
        sn.setStyle({ fillStyle: c, strokeStyle: c })
        if (!e.rest) sn.setLedgerLineStyle({ fillStyle: c, strokeStyle: c, lineWidth: 1.4 })
        return sn
      })
      if (!notes.length) continue
      const voice = new VexVoice({ num_beats: ex.beats, beat_value: 4 }).setMode(VexVoice.Mode.SOFT)
      voice.addTickables(notes)
      const beams = Beam.generateBeams(notes, { groups: [new Fraction(1, 4)] })
      new Formatter().joinVoices([voice]).format([voice], Math.max(30, st.getNoteEndX() - st.getNoteStartX() - 12))
      voice.draw(ctx, st)
      beams.forEach((b) => b.setContext(ctx).draw())
      notes.forEach((sn, k) => {
        const cx = (sn.getNoteHeadBeginX() + sn.getNoteHeadEndX()) / 2
        out[events[k].id] = { x: cx * s, top: top * s + offsetY.value, bottom: (top + STAFF_H) * s + offsetY.value }
      })
    }
  }
  layout.value = out
}

const cursor = computed(() => {
  const l = props.cursorId ? layout.value[props.cursorId] : null
  if (!l) return null
  const pad = 1.6 * LINE_SPACING * scale.value
  return { x: l.x, top: l.top - pad, height: l.bottom - l.top + 2 * pad }
})

const labelItems = computed(() =>
  Object.entries(props.labels)
    .map(([id, text]) => {
      const l = layout.value[id]
      if (!l) return null
      return { id, text, x: l.x, y: l.bottom + 2.4 * LINE_SPACING * scale.value, style: props.styles[id] ?? 'default' }
    })
    .filter((v): v is NonNullable<typeof v> => !!v),
)

let ro: ResizeObserver | undefined
let raf = 0
function scheduleDraw() {
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(draw)
}
onMounted(() => {
  ro = new ResizeObserver(([entry]) => {
    const r = entry.contentRect
    size.value = { w: Math.floor(r.width), h: Math.floor(r.height) }
    scheduleDraw()
  })
  ro.observe(root.value!)
})
onBeforeUnmount(() => {
  ro?.disconnect()
  cancelAnimationFrame(raf)
})
watch(
  () => [props.exercise, props.styles, props.compact, colors.value],
  () => nextTick(draw),
  { deep: true },
)
</script>

<template>
  <div ref="root" class="rhythm-staff">
    <div
      v-if="cursor"
      class="cursor"
      :style="{
        transform: `translateX(${cursor.x}px)`,
        width: `${30 * scale}px`,
        marginLeft: `${-15 * scale}px`,
        top: `${cursor.top}px`,
        height: `${cursor.height}px`,
      }"
      aria-hidden="true"
    />
    <div ref="canvas" class="canvas" :style="{ top: `${offsetY}px` }" />
    <span
      v-for="l in labelItems"
      :key="l.id"
      class="note-label"
      :class="l.style"
      :style="{ left: `${l.x}px`, top: `${l.y}px`, fontSize: `${Math.max(11, 6.5 * scale)}px` }"
      >{{ l.text }}</span
    >
  </div>
</template>

<style scoped>
.rhythm-staff { position: relative; width: 100%; height: 100%; overflow: hidden; }
.canvas { position: absolute; left: 0; right: 0; }
.canvas :deep(svg) { display: block; overflow: visible; }
.cursor {
  position: absolute; left: 0; border-radius: 999px;
  background: rgba(var(--v-theme-primary), 0.16);
  border: 2px solid rgba(var(--v-theme-primary), 0.55);
  transition: transform 0.12s ease-out;
  pointer-events: none;
}
.note-label {
  position: absolute; transform: translate(-50%, -50%); padding: 1px 7px; border-radius: 999px;
  font-weight: 700; pointer-events: none; white-space: nowrap;
  background: var(--card); border: 1.5px solid currentColor; color: var(--ink-2);
  animation: pop 0.25s ease-out;
}
.note-label.wrong { color: var(--bad); }
.note-label.correct { color: var(--good); }
@keyframes pop { from { transform: translate(-50%, -50%) scale(0.6); opacity: 0; } }
</style>
