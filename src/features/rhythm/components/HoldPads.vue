<script setup lang="ts">
/**
 * Boutons à tenir : on appuie au début de la note et on relâche à sa fin.
 * Un seul grand bouton Do, ou les sept notes. Clavier : espace (ou C) pour Do seul ; C…B ou 1…7 pour les notes.
 * Les instants viennent de `timeStamp` des événements (même horloge que performance.now()).
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { SOLFEGE, STEPS, type Step } from '@/music/model'

const props = defineProps<{ steps: Step[]; disabled?: boolean }>()
const emit = defineEmits<{ press: [Step, number]; release: [Step, number] }>()

/** Notes tenues, par source (pointeur ou touche) : un relâchement ne vaut que pour l'appui qu'il termine. */
const held = ref<Record<string, Step>>({})

function down(source: string, step: Step, at: number) {
  if (props.disabled || held.value[source]) return
  held.value = { ...held.value, [source]: step }
  emit('press', step, at)
}
function up(source: string, at: number) {
  const step = held.value[source]
  if (!step) return
  const next = { ...held.value }
  delete next[source]
  held.value = next
  emit('release', step, at)
}
const isHeld = (step: Step) => Object.values(held.value).includes(step)

function onPointerDown(e: PointerEvent, step: Step) {
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  down(`p${e.pointerId}`, step, e.timeStamp)
}
function onPointerUp(e: PointerEvent) {
  up(`p${e.pointerId}`, e.timeStamp)
}

function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}
const LETTERS: Record<string, Step> = { c: 'C', d: 'D', e: 'E', f: 'F', g: 'G', a: 'A', b: 'B' }
function keyStep(e: KeyboardEvent): Step | undefined {
  const k = e.key.toLowerCase()
  if (props.steps.length === 1) return k === ' ' || k === 'c' || k === 'enter' ? props.steps[0] : undefined
  return LETTERS[k] ?? (/^[1-7]$/.test(k) ? STEPS[Number(k) - 1] : undefined)
}
function onKeyDown(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return
  const step = keyStep(e)
  if (!step) return
  e.preventDefault()
  if (!e.repeat) down(`k${e.code}`, step, e.timeStamp)
}
function onKeyUp(e: KeyboardEvent) {
  if (keyStep(e)) e.preventDefault()
  up(`k${e.code}`, e.timeStamp)
}
// fenêtre quittée en tenant une note : on la relâche
function releaseAll() {
  for (const source of Object.keys(held.value)) up(source, performance.now())
}
onMounted(() => {
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', releaseAll)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('blur', releaseAll)
})

defineExpose({ releaseAll })
</script>

<template>
  <div class="pads" :class="{ single: steps.length === 1 }" role="group" aria-label="Jouer le rythme">
    <button
      v-for="step in steps"
      :key="step"
      type="button"
      class="bos-btn pad"
      :class="{ 'is-pressed': isHeld(step) }"
      :disabled="disabled"
      :aria-label="steps.length === 1 ? `${SOLFEGE[step]} (garder enfoncé, ou barre d'espace)` : SOLFEGE[step]"
      @pointerdown.prevent="onPointerDown($event, step)"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @lostpointercapture="onPointerUp"
      @contextmenu.prevent
      @keydown.space.prevent
      @keydown.enter.prevent
    >
      {{ SOLFEGE[step] }}
    </button>
  </div>
</template>

<style scoped>
.pads { display: grid; grid-template-columns: repeat(7, 1fr); gap: clamp(4px, 1.2vw, 12px); }
.pads.single { grid-template-columns: 1fr; }
.pad {
  min-height: clamp(52px, 14dvh, 84px); padding: 0 2px; font-size: clamp(1rem, 2.8vw, 1.35rem); font-weight: 800;
  touch-action: none; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none;
}
.single .pad { min-height: clamp(64px, 18dvh, 110px); font-size: clamp(1.3rem, 4vw, 1.8rem); }
.pad.is-pressed { background: var(--accent); color: #fff; }
</style>
