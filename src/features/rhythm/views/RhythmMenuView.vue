<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { mdiAlertCircleOutline, mdiArrowLeft, mdiPlay, mdiRefresh } from '@mdi/js'
import BrandMark from '@/components/BrandMark.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'
import FullscreenToggle from '@/components/FullscreenToggle.vue'
import SoundToggle from '@/components/SoundToggle.vue'
import RhythmStaff from '../components/RhythmStaff.vue'
import { canGenerate, generateExercise } from '../generator'
import {
  BEAT_OPTIONS,
  loadRhythmSettings,
  MEASURE_OPTIONS,
  normalizeValues,
  NOTE_VALUES,
  PITCH_OPTIONS,
  REST_VALUES,
  rhythmFromQuery,
  rhythmToQuery,
  saveRhythmSettings,
  TOLERANCE_OPTIONS,
  type RhythmValue,
} from '../settings'

const route = useRoute()
const router = useRouter()
const settings = ref(rhythmFromQuery(route.query, loadRhythmSettings()))

const sameQuery = (a: Record<string, unknown>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(b).every(([k, v]) => a[k] === v)
// l'URL reflète toujours les réglages courants (même logique que le menu Mélodie)
watch(
  settings,
  () => {
    saveRhythmSettings(settings.value)
    const q = rhythmToQuery(settings.value)
    if (!sameQuery(route.query, q)) router.replace({ query: q })
  },
  { deep: true, immediate: true },
)
// requête modifiée pendant que la vue est montée (lien, navigation) : on l'applique
watch(
  () => route.query,
  (q) => {
    const next = rhythmFromQuery(q, settings.value)
    if (!sameQuery(rhythmToQuery(settings.value), rhythmToQuery(next))) settings.value = next
  },
)

function toggle(v: RhythmValue) {
  const has = settings.value.values.includes(v)
  const next = has ? settings.value.values.filter((x) => x !== v) : [...settings.value.values, v]
  settings.value.values = normalizeValues(next)
}

const playable = computed(() => canGenerate(settings.value))
const problem = computed(() => {
  const v = settings.value.values
  if (!v.some((x) => !x.endsWith('r'))) return 'Choisis au moins une valeur de note.'
  if (!playable.value) return `Ces valeurs ne remplissent pas une mesure à ${settings.value.beats} temps.`
  return ''
})

// aperçu : une mesure tirée avec les réglages courants
const sampleSeed = ref(0)
const sample = computed(() => {
  void sampleSeed.value
  return playable.value ? generateExercise({ ...settings.value, measures: 1 }) : null
})

function play() {
  if (!playable.value) return
  router.push({ name: 'rhythm-play', query: rhythmToQuery(settings.value) })
}
</script>

<template>
  <div class="menu">
    <header class="topbar">
      <router-link :to="{ name: 'read' }" class="brand" aria-label="Retour à Lecture">
        <v-icon :icon="mdiArrowLeft" size="20" /><BrandMark /><span>Rythme</span>
      </router-link>
      <div class="topbar-actions">
        <SoundToggle /><FullscreenToggle /><ThemeToggle />
      </div>
    </header>

    <main class="menu-main">
      <div class="hero">
        <h1>Lis les rythmes.</h1>
        <p class="lead">
          Garde le bouton enfoncé le temps de chaque note, à ton tempo. Juste ou pas, tu entends ensuite le bon rythme.
        </p>
      </div>

      <form class="settings card" @submit.prevent="play">
        <div class="row wrap" role="group" aria-label="Notes">
          <span class="kicker">Notes</span>
          <button
            v-for="v in NOTE_VALUES"
            :key="v.value"
            type="button"
            class="chip"
            :class="{ active: settings.values.includes(v.value) }"
            :aria-pressed="settings.values.includes(v.value)"
            @click="toggle(v.value)"
          >
            {{ v.label }}
          </button>
        </div>
        <div class="row wrap" role="group" aria-label="Silences">
          <span class="kicker">Silences</span>
          <button
            v-for="v in REST_VALUES"
            :key="v.value"
            type="button"
            class="chip"
            :class="{ active: settings.values.includes(v.value) }"
            :aria-pressed="settings.values.includes(v.value)"
            @click="toggle(v.value)"
          >
            {{ v.label }}
          </button>
        </div>

        <div class="cols">
          <div class="row" role="radiogroup" aria-label="Nombre de mesures">
            <span class="kicker">Mesures</span>
            <button
              v-for="m in MEASURE_OPTIONS"
              :key="m"
              type="button"
              role="radio"
              class="chip num"
              :class="{ active: settings.measures === m }"
              :aria-checked="settings.measures === m"
              @click="settings.measures = m"
            >
              {{ m }}
            </button>
          </div>
          <div class="row" role="radiogroup" aria-label="Chiffrage">
            <span class="kicker">Chiffrage</span>
            <button
              v-for="b in BEAT_OPTIONS"
              :key="b"
              type="button"
              role="radio"
              class="chip num mono"
              :class="{ active: settings.beats === b }"
              :aria-checked="settings.beats === b"
              @click="settings.beats = b"
            >
              {{ b }}/4
            </button>
          </div>
        </div>

        <div class="row wrap" role="radiogroup" aria-label="Boutons">
          <span class="kicker">Boutons</span>
          <button
            v-for="o in PITCH_OPTIONS"
            :key="o.value"
            type="button"
            role="radio"
            class="chip"
            :class="{ active: settings.pitches === o.value }"
            :aria-checked="settings.pitches === o.value"
            @click="settings.pitches = o.value"
          >
            {{ o.label }}
          </button>
        </div>
        <div class="row wrap" role="radiogroup" aria-label="Exigence">
          <span class="kicker">Exigence</span>
          <button
            v-for="o in TOLERANCE_OPTIONS"
            :key="o.value"
            type="button"
            role="radio"
            class="chip"
            :class="{ active: settings.tolerance === o.value }"
            :aria-checked="settings.tolerance === o.value"
            @click="settings.tolerance = o.value"
          >
            {{ o.label }}
          </button>
        </div>

        <div class="preview">
          <div class="preview-staff" aria-hidden="true">
            <RhythmStaff v-if="sample" :exercise="sample" :max-scale="1.1" compact />
          </div>
          <button
            class="bos-btn small round icon"
            type="button"
            aria-label="Autre exemple"
            :disabled="!playable"
            @click="sampleSeed++"
          >
            <v-icon :icon="mdiRefresh" size="18" />
          </button>
        </div>

        <div class="play-row">
          <p v-if="problem" class="warn"><v-icon :icon="mdiAlertCircleOutline" size="18" /> {{ problem }}</p>
          <span v-else />
          <button class="bos-btn primary play" type="submit" :disabled="!playable">
            <v-icon :icon="mdiPlay" size="22" /> Jouer
          </button>
        </div>
      </form>
    </main>
  </div>
</template>

<style scoped>
.menu {
  min-height: 100dvh; max-width: 1100px; margin: 0 auto;
  padding: 0 max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
}
.topbar { display: flex; align-items: center; justify-content: space-between; padding: 12px 0; }
.topbar-actions { display: flex; gap: 8px; }
.brand { color: var(--ink); text-decoration: none; display: inline-flex; align-items: center; gap: 10px; font-weight: 800; font-size: 1.25rem; letter-spacing: -0.02em; }

.menu-main { display: grid; gap: 20px 32px; grid-template-columns: 1fr 1.4fr; align-items: center; }
.hero h1 { font-size: clamp(2.2rem, 7vw, 4.4rem); }
.lead { font-size: 1.1rem; color: var(--ink-2); max-width: 32ch; margin: 12px 0 0; }

.settings { padding: clamp(12px, 3vw, 22px); display: flex; flex-direction: column; gap: 12px; }
.row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.row.wrap { flex-wrap: wrap; }
.row .kicker { min-width: 6.2em; }
.cols { display: flex; flex-wrap: wrap; gap: 12px 24px; }
.chip {
  min-height: 34px; padding: 0 10px; border-radius: 999px; border: 1.5px solid var(--line);
  background: var(--paper); color: var(--ink); font: inherit; font-size: 0.88rem; font-weight: 600; cursor: pointer;
}
.chip.num { min-width: 40px; }
.chip.active { border-color: var(--ink); background: var(--ink); color: var(--paper); }
.chip:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }

.preview { display: flex; align-items: center; gap: 8px; }
.preview-staff { flex: 1; min-width: 0; height: 84px; pointer-events: none; }
.bos-btn.icon { width: 36px; min-height: 36px; flex: none; }

.play-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.warn { margin: 0; display: flex; align-items: center; gap: 6px; font-size: 0.88rem; font-weight: 600; color: var(--bad); }
.play { min-width: 150px; font-size: 1.1rem; }

@media (orientation: landscape) and (max-height: 500px) {
  .topbar { padding: 6px 0; }
  .hero h1 { font-size: 2.2rem; }
  .lead { font-size: 0.95rem; }
  .settings { gap: 8px; padding: 12px 14px; }
  .preview-staff { height: 60px; }
  .bos-btn.play { min-height: 44px; }
}
@media (max-width: 760px) and (orientation: portrait) {
  .menu-main { grid-template-columns: 1fr; }
  .lead { max-width: none; }
}
</style>
