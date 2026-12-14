<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { mdiArrowLeft, mdiPencilOutline, mdiPlay, mdiPlus, mdiTune } from '@mdi/js'
import { parsePitch, type Clef, type Score } from '@/music/model'
import StaffView from '@/music/render/StaffView.vue'
import BrandMark from '@/components/BrandMark.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'
import FullscreenToggle from '@/components/FullscreenToggle.vue'
import SoundToggle from '@/components/SoundToggle.vue'
import {
  CLEF_MODES,
  durationWords,
  isTimed,
  saveSettings,
  settingsFromQuery,
  settingsToQuery,
  summary,
  type ClefMode,
  type ReadingSettings,
} from '../settings'
import { getBestScore } from '../bestScores'
import RangeDialog from '../components/RangeDialog.vue'
import ProfileDialog from '../components/ProfileDialog.vue'
import {
  activeProfile,
  addProfile,
  copySettings,
  loadProfiles,
  MAX_PROFILES,
  removeProfile,
  renameProfile,
  saveProfiles,
  selectProfile,
  updateActiveSettings,
  type ProfileStore,
} from '../profiles'

const route = useRoute()
const router = useRouter()

// Profils : les réglages courants sont ceux du profil actif, enregistrés à chaque changement
const profiles = ref<ProfileStore>(loadProfiles())
const current = computed(() => activeProfile(profiles.value))
const settings = ref(settingsFromQuery(route.query, current.value.settings))
function setProfiles(next: ProfileStore) {
  profiles.value = next
  saveProfiles(next)
}
function switchTo(next: ProfileStore) {
  setProfiles(next)
  settings.value = copySettings(activeProfile(next).settings)
}
const onSelectProfile = (id: string) => id !== current.value.id && switchTo(selectProfile(profiles.value, id))
const onAddProfile = () => switchTo(addProfile(profiles.value, settings.value))
const onRenameProfile = (name: string) => setProfiles(renameProfile(profiles.value, current.value.id, name))
const onRemoveProfile = () => switchTo(removeProfile(profiles.value, current.value.id))
const profileOpen = ref(false)
const timed = computed(() => isTimed(settings.value))
const lead = computed(() =>
  timed.value ? `${durationWords(settings.value.duration)} pour en nommer un maximum.` : 'Sans limite de temps : à ton rythme, sans record.',
)
const clefMode = computed({
  get: () => settings.value.clefMode,
  set: (v: ClefMode) => {
    settings.value.clefMode = v
  },
})

// L'URL reflète toujours les réglages courants : sans ça, une requête périmée
// (« Retour » depuis le jeu) écraserait au rechargement les réglages sauvegardés.
const sameQuery = (a: Record<string, unknown>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(b).every(([k, v]) => a[k] === v)
watch(
  settings,
  () => {
    saveSettings(settings.value)
    setProfiles(updateActiveSettings(profiles.value, settings.value))
    const q = settingsToQuery(settings.value)
    if (!sameQuery(route.query, q)) router.replace({ query: q })
  },
  { deep: true, immediate: true },
)
// Requête modifiée pendant que la vue est montée (lien, navigation) : on l'applique.
watch(
  () => route.query,
  (q) => {
    const next = settingsFromQuery(q, settings.value)
    if (!sameQuery(settingsToQuery(settings.value), settingsToQuery(next))) settings.value = next
  },
)

const best = computed(() => getBestScore(settings.value))

const rangeOpen = ref(false)
function applyRange(s: ReadingSettings) {
  settings.value = s
}

// Mini-portées d'illustration des cartes de clé (même composant que le jeu)
const SAMPLE: Record<Clef, string[]> = { treble: ['G4', 'B4', 'D5'], bass: ['F3', 'D3', 'B2'] }
function miniScore(mode: ClefMode): Score {
  const clefs: Clef[] = mode === 'both' ? ['treble', 'bass'] : [mode]
  return {
    id: `mini-${mode}`,
    bpm: 60,
    timeSignature: [4, 4],
    staves: clefs.map((clef) => ({
      id: clef,
      clef,
      voices: [
        {
          id: 'v',
          notes: (mode === 'both' ? SAMPLE[clef].slice(0, 2) : SAMPLE[clef]).map((p, i) => ({
            id: `${mode}-${clef}-${i}`,
            pitch: parsePitch(p),
            duration: 'q' as const,
          })),
        },
      ],
    })),
  }
}
const minis = Object.fromEntries(CLEF_MODES.map((m) => [m.value, miniScore(m.value)])) as Record<ClefMode, Score>
const miniExtents = (mode: ClefMode) =>
  mode === 'both'
    ? [
        { above: 0.8, below: 0.5 },
        { above: 0.5, below: 0.8 },
      ]
    : [{ above: 1, below: 1 }]

function play() {
  router.push({ name: 'play', query: settingsToQuery(settings.value) })
}
</script>

<template>
  <div class="menu">
    <header class="topbar">
      <router-link :to="{ name: 'read' }" class="brand" aria-label="Retour à Lecture">
        <v-icon :icon="mdiArrowLeft" size="20" /><BrandMark /><span>Mélodie</span>
      </router-link>
      <div class="topbar-actions">
        <SoundToggle /><FullscreenToggle /><ThemeToggle />
      </div>
    </header>

    <main class="menu-main">
      <div class="hero">
        <h1>Lis les notes.</h1>
        <p class="lead">{{ lead }} Une note juste&nbsp;: +1. Une&nbsp;fausse&nbsp;:&nbsp;−1.</p>
      </div>

      <form class="settings card" @submit.prevent="play">
        <div class="profiles-row">
          <span class="kicker">Profil</span>
          <div class="profiles" role="radiogroup" aria-label="Profil de réglages">
            <button
              v-for="p in profiles.profiles"
              :key="p.id"
              class="profile-chip"
              :class="{ active: p.id === current.id }"
              type="button"
              role="radio"
              :aria-checked="p.id === current.id"
              @click="onSelectProfile(p.id)"
            >
              {{ p.name }}
            </button>
          </div>
          <button class="bos-btn small round icon" type="button" :aria-label="`Renommer ou supprimer « ${current.name} »`" @click="profileOpen = true">
            <v-icon :icon="mdiPencilOutline" size="18" />
          </button>
          <button
            class="bos-btn small round icon"
            type="button"
            aria-label="Nouveau profil (copie des réglages actuels)"
            :disabled="profiles.profiles.length >= MAX_PROFILES"
            @click="onAddProfile"
          >
            <v-icon :icon="mdiPlus" size="18" />
          </button>
        </div>

        <fieldset>
          <legend class="kicker">Clé</legend>
          <div class="clefs">
            <label v-for="m in CLEF_MODES" :key="m.value" class="clef-card" :class="{ active: clefMode === m.value }">
              <input v-model="clefMode" type="radio" name="clef" :value="m.value" class="sr-only" />
              <div class="mini" :class="{ tall: m.value === 'both' }">
                <StaffView :score="minis[m.value]" :extents="miniExtents(m.value)" :max-scale="1" />
              </div>
              <span>{{ m.label }}</span>
            </label>
          </div>
        </fieldset>

        <div class="notes-row">
          <span class="kicker">Notes</span>
          <span class="summary">{{ summary(settings) }}</span>
          <button class="bos-btn small" type="button" @click="rangeOpen = true">
            <v-icon :icon="mdiTune" size="18" /> Régler
          </button>
        </div>

        <div class="play-row">
          <span v-if="timed" class="best">Record&nbsp;: <b class="mono">{{ best || '—' }}</b></span>
          <span v-else class="best">Pas de record</span>
          <button class="bos-btn primary play" type="submit">
            <v-icon :icon="mdiPlay" size="22" /> Jouer
          </button>
        </div>
      </form>
    </main>

    <RangeDialog v-model="rangeOpen" :settings="settings" @apply="applyRange" />
    <ProfileDialog
      v-model="profileOpen"
      :name="current.name"
      :can-delete="profiles.profiles.length > 1"
      @rename="onRenameProfile"
      @remove="onRemoveProfile"
    />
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

.menu-main { display: grid; gap: 20px 32px; grid-template-columns: 1fr 1.25fr; align-items: center; }
.hero h1 { font-size: clamp(2.2rem, 7vw, 4.4rem); }
.lead { font-size: 1.1rem; color: var(--ink-2); max-width: 30ch; margin: 12px 0 0; }

.settings { padding: clamp(12px, 3vw, 22px); display: flex; flex-direction: column; gap: 14px; }
fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
legend { margin-bottom: 8px; }
.sr-only { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }

.clefs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.clef-card {
  display: flex; flex-direction: column; align-items: center; gap: 4px; cursor: pointer;
  border: 2px solid var(--line); border-radius: 14px; padding: 6px 6px 8px; background: var(--paper);
  font-weight: 700; font-size: 0.92rem; transition: border-color 0.15s, box-shadow 0.15s, transform 0.08s;
}
.clef-card:has(input:focus-visible) { outline: 3px solid var(--accent); outline-offset: 2px; }
.clef-card.active { border-color: var(--ink); box-shadow: 0 3px 0 var(--ink); background: var(--card); }
.clef-card.active span { color: var(--accent); }
.mini { width: 100%; height: 64px; pointer-events: none; }

.profiles-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.profiles {
  flex: 1; min-width: 0; display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none;
  padding: 2px 2px 5px; margin-bottom: -3px;
}
.profiles::-webkit-scrollbar { display: none; }
.profile-chip {
  flex: none; max-width: 14ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  min-height: 34px; padding: 0 12px; border-radius: 999px; cursor: pointer;
  border: 2px solid var(--line); background: var(--paper); color: var(--ink);
  font: inherit; font-weight: 700; font-size: 0.88rem;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.profile-chip:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.profile-chip.active { border-color: var(--ink); box-shadow: 0 3px 0 var(--ink); background: var(--card); color: var(--accent); }
.bos-btn.icon { width: 36px; min-height: 36px; flex: none; }

.notes-row { display: flex; align-items: center; gap: 10px; }
.summary { flex: 1; min-width: 0; font-weight: 600; font-size: 0.92rem; }

.play-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.best { color: var(--ink-2); }
.best b { color: var(--ink); }
.play { min-width: 150px; font-size: 1.1rem; }

/* Mobile paysage (peu de hauteur) : tout tient sans scroll */
@media (orientation: landscape) and (max-height: 500px) {
  .topbar { padding: 6px 0; }
  .hero h1 { font-size: 2.2rem; }
  .lead { font-size: 0.95rem; }
  .menu-main { gap: 12px 24px; }
  .settings { gap: 8px; padding: 12px 14px; }
  .mini { height: 46px; }
  .bos-btn.play { min-height: 44px; }
}
/* Portrait / étroit : une colonne */
@media (max-width: 700px) and (orientation: portrait) {
  .menu-main { grid-template-columns: 1fr; }
  .lead { max-width: none; }
}
</style>
