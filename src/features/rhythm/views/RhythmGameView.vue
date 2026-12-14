<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { mdiArrowLeft, mdiSkipNext } from '@mdi/js'
import { SOLFEGE, STEPS, type Pitch, type Step } from '@/music/model'
import RotateHint from '@/components/RotateHint.vue'
import FullscreenToggle from '@/components/FullscreenToggle.vue'
import SoundToggle from '@/components/SoundToggle.vue'
import { holdPitch, preloadPiano } from '@/music/audio/piano'
import { soundOn } from '@/music/audio/soundPref'
import RhythmStaff, { type EventStyle } from '../components/RhythmStaff.vue'
import HoldPads from '../components/HoldPads.vue'
import { createRhythmGame } from '../game'
import { DO_PITCH, playedNotes } from '../generator'
import type { Fault } from '../evaluate'
import { playRhythm, type Playback } from '../playback'
import { loadRhythmSettings, rhythmFromQuery, rhythmSummary, rhythmToQuery } from '../settings'

const route = useRoute()
const router = useRouter()
const settings = computed(() => rhythmFromQuery(route.query, loadRhythmSettings()))

const game = createRhythmGame()
const { state } = game

const pads = ref<InstanceType<typeof HoldPads>>()
const steps = computed<Step[]>(() => (settings.value.pitches === 'do' ? ['C'] : [...STEPS]))
const notes = computed(() => (state.exercise ? playedNotes(state.exercise) : []))

// ---------- relecture ----------
const playingId = ref<string | null>(null)
const count = ref<number | null>(null)
const listening = ref(false)
let playback: Playback | null = null
let timers: ReturnType<typeof setTimeout>[] = []
const later = (fn: () => void, ms: number) => timers.push(setTimeout(fn, ms))

function stopAll() {
  playback?.stop()
  playback = null
  timers.forEach(clearTimeout)
  timers = []
  playingId.value = null
  count.value = null
  listening.value = false
}

function listen() {
  if (!state.exercise) return
  listening.value = true
  playback = playRhythm(state.exercise, game.playbackBpm(), {
    onCount: (b) => (count.value = b),
    onEvent: (id) => (playingId.value = id),
    onEnd: () => {
      listening.value = false
      later(nextExercise, 500)
    },
  })
}

function nextExercise() {
  stopAll()
  game.next()
}

// ---------- jeu ----------
let raf = 0
function loop() {
  game.tick(performance.now())
  raf = requestAnimationFrame(loop)
}

function start() {
  stopAll()
  game.setup(settings.value)
}

/** Sons des notes tenues, par note. */
const sounding = new Map<Step, () => void>()
function soundFor(step: Step, index: number): Pitch {
  if (settings.value.pitches === 'do') return DO_PITCH
  const expected = notes.value[index]?.pitch
  // bonne note : on l'entend à sa hauteur écrite ; sinon la note jouée, à l'octave de la note attendue
  return expected && expected.step === step ? expected : { step, octave: expected?.octave ?? 4 }
}
function onPress(step: Step, at: number) {
  const index = game.press(step, at)
  if (index === null) return
  sounding.get(step)?.()
  sounding.set(step, holdPitch(soundFor(step, index)))
}
function onRelease(step: Step, at: number) {
  sounding.get(step)?.()
  sounding.delete(step)
  game.release(step, at)
}
function silence() {
  sounding.forEach((stop) => stop())
  sounding.clear()
}

// essai terminé : verdict, puis relecture du bon rythme, puis exercice suivant
watch(
  () => state.phase,
  (p) => {
    if (p !== 'review') return
    pads.value?.releaseAll()
    silence()
    later(listen, 900)
  },
)

// ---------- affichage ----------
const styles = computed<Record<string, EventStyle>>(() => {
  const out: Record<string, EventStyle> = {}
  const ev = state.evaluation
  if (state.phase === 'review' && ev) {
    notes.value.forEach((n, i) => (out[n.id] = ev.verdicts[i]?.ok ? 'correct' : 'wrong'))
  } else {
    // note en train d'être tenue
    state.presses.forEach((p, i) => {
      const n = notes.value[i]
      if (n && p.up === null) out[n.id] = 'current'
    })
  }
  if (playingId.value) out[playingId.value] = 'current'
  return out
})

// notes oubliées : en rouge, sans étiquette (elles se chevaucheraient), comptées dans le verdict
const FAULT_LABEL: Record<Exclude<Fault, 'pitch' | 'missing'>, string> = {
  short: 'trop court',
  long: 'trop long',
  held: 'silence',
  released: 'à tenir',
}
const labels = computed(() => {
  const out: Record<string, string> = {}
  const ev = state.evaluation
  if (state.phase !== 'review' || !ev) return out
  notes.value.forEach((n, i) => {
    const fault = ev.verdicts[i]?.faults[0]
    if (!fault || fault === 'missing') return
    out[n.id] = fault === 'pitch' ? SOLFEGE[n.pitch!.step] : FAULT_LABEL[fault]
  })
  return out
})
const missing = computed(() => state.evaluation?.verdicts.filter((v) => v.faults.includes('missing')).length ?? 0)

const hint = computed(() =>
  settings.value.pitches === 'do'
    ? 'Garde Do enfoncé le temps de chaque note, relâche pendant les silences. À ton tempo.'
    : 'Garde chaque note enfoncée le temps de sa valeur, relâche pendant les silences. À ton tempo.',
)

function quit() {
  router.push({ name: 'rhythm', query: rhythmToQuery(settings.value) })
}

onMounted(() => {
  start()
  raf = requestAnimationFrame(loop)
})
watch(soundOn, (on) => on && preloadPiano(), { immediate: true })
watch(() => JSON.stringify(rhythmToQuery(settings.value)), start)
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  stopAll()
  silence()
})
</script>

<template>
  <div class="rgame">
    <header class="game-head">
      <button class="bos-btn small round" type="button" aria-label="Retour au menu" @click="quit">
        <v-icon :icon="mdiArrowLeft" size="20" />
      </button>
      <div class="tally">
        <span class="kicker">{{ rhythmSummary(settings) }}</span>
        <span class="score">
          <b class="mono good">{{ state.correct }}</b><span class="of"> / {{ state.done }}</span>
          <span v-if="state.streak > 1" class="streak">série de {{ state.streak }}</span>
        </span>
      </div>
      <SoundToggle />
      <FullscreenToggle />
    </header>

    <RotateHint inline />

    <section class="staff card">
      <div class="staff-area">
        <template v-if="state.exercise">
          <RhythmStaff :exercise="state.exercise" :styles="styles" :labels="labels" :cursor-id="playingId" />
          <Transition name="count">
            <div v-if="count" :key="count" class="count mono" aria-live="polite">{{ count }}</div>
          </Transition>
        </template>
        <p v-else class="empty">Ces valeurs ne remplissent pas une mesure. Change-les dans le menu.</p>
      </div>

      <div class="status" aria-live="polite">
        <span v-if="state.phase === 'ready'" class="pill hint">{{ hint }}</span>
        <template v-else-if="state.phase === 'review'">
          <span class="verdict" :class="state.evaluation?.ok ? 'ok' : 'ko'">
            {{ state.evaluation?.ok ? 'Juste !' : 'Pas tout à fait' }}
          </span>
          <span v-if="missing" class="missing">{{ missing }} note{{ missing > 1 ? 's' : '' }} pas jouée{{ missing > 1 ? 's' : '' }}</span>
          <span class="listen">{{ listening ? 'Écoute le bon rythme…' : '' }}</span>
          <button class="bos-btn small" type="button" @click="nextExercise">
            Suivant <v-icon :icon="mdiSkipNext" size="18" />
          </button>
        </template>
      </div>
    </section>

    <HoldPads
      ref="pads"
      :steps="steps"
      :disabled="!state.exercise || state.phase === 'review'"
      @press="onPress"
      @release="onRelease"
    />
  </div>
</template>

<style scoped>
.rgame {
  height: 100dvh; display: flex; flex-direction: column; gap: clamp(6px, 2dvh, 14px);
  padding: max(8px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right))
    max(10px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  max-width: 1100px; margin: 0 auto; width: 100%;
}
.game-head { display: flex; align-items: center; gap: 10px; }
.tally { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; line-height: 1.2; }
.tally .kicker { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; font-size: 0.7rem; }
.score { font-size: 1.1rem; display: inline-flex; align-items: baseline; gap: 2px; }
.score .good { color: var(--good); font-size: 1.3rem; }
.of { color: var(--ink-2); }
.streak { margin-left: 10px; font-size: 0.82rem; font-weight: 700; color: var(--accent); }

.staff { flex: 1; min-height: 0; padding: 4px 8px 8px; overflow: hidden; display: flex; flex-direction: column; }
.staff-area { position: relative; flex: 1; min-height: 0; }
.empty { display: grid; place-items: center; height: 100%; margin: 0; color: var(--ink-2); text-align: center; }
.status {
  flex: none; min-height: 36px;
  display: flex; align-items: center; justify-content: center; gap: 6px 12px; flex-wrap: wrap;
}
.hint { white-space: normal; text-align: center; max-width: 100%; }
.verdict { font-weight: 800; font-size: 1.15rem; }
.verdict.ok { color: var(--good); }
.verdict.ko { color: var(--bad); }
.missing { color: var(--bad); font-weight: 600; font-size: 0.92rem; }
.listen { color: var(--ink-2); font-size: 0.92rem; min-width: 0; }
.status .bos-btn { gap: 4px; }

.count {
  position: absolute; top: 8px; right: 14px; font-size: clamp(1.8rem, 8dvh, 3rem); font-weight: 700;
  color: var(--accent); pointer-events: none;
}
.count-enter-active { transition: transform 0.2s cubic-bezier(0.3, 0.7, 0.3, 1.4), opacity 0.2s; }
.count-leave-active { transition: opacity 0.15s; position: absolute; }
.count-enter-from { transform: scale(0.4); opacity: 0; }
.count-leave-to { opacity: 0; }
</style>
