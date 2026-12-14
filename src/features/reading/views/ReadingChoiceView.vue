<script setup lang="ts">
import { mdiArrowLeft, mdiMetronome, mdiMusicNote } from '@mdi/js'
import { parsePitch, type Score } from '@/music/model'
import StaffView from '@/music/render/StaffView.vue'
import BrandMark from '@/components/BrandMark.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'
import FullscreenToggle from '@/components/FullscreenToggle.vue'
import RhythmStaff from '@/features/rhythm/components/RhythmStaff.vue'
import { buildExercise } from '@/features/rhythm/generator'

// Illustrations : quelques notes à nommer, une mesure à taper
const melodyScore: Score = {
  id: 'choice-melody',
  bpm: 60,
  timeSignature: [4, 4],
  staves: [
    {
      id: 'treble',
      clef: 'treble',
      voices: [{ id: 'v', notes: ['G4', 'B4', 'D5'].map((p, i) => ({ id: `m${i}`, pitch: parsePitch(p), duration: 'q' as const })) }],
    },
  ],
}
const rhythmExercise = buildExercise(4, 1, ['q', '8', '8', 'qr', 'q'])
</script>

<template>
  <div class="choice-page">
    <header class="topbar">
      <router-link :to="{ name: 'home' }" class="brand" aria-label="Accueil">
        <v-icon :icon="mdiArrowLeft" size="20" /><BrandMark /><span>Lecture</span>
      </router-link>
      <div class="topbar-actions"><FullscreenToggle /><ThemeToggle /></div>
    </header>

    <main class="choices">
      <router-link :to="{ name: 'melody' }" class="choice card">
        <div class="mini" aria-hidden="true">
          <StaffView :score="melodyScore" :extents="[{ above: 1, below: 1 }]" :max-scale="1" />
        </div>
        <h2><v-icon :icon="mdiMusicNote" size="24" /> Mélodie</h2>
        <p>Nomme les notes</p>
      </router-link>
      <router-link :to="{ name: 'rhythm' }" class="choice card">
        <div class="mini" aria-hidden="true">
          <RhythmStaff :exercise="rhythmExercise" :max-scale="1" compact />
        </div>
        <h2><v-icon :icon="mdiMetronome" size="24" /> Rythme</h2>
        <p>Tape les rythmes</p>
      </router-link>
    </main>
  </div>
</template>

<style scoped>
.choice-page {
  min-height: 100dvh; width: 100%; max-width: 1100px; margin: 0 auto; display: flex; flex-direction: column;
  padding: 0 max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
}
.topbar { display: flex; align-items: center; justify-content: space-between; padding: 12px 0; }
.topbar-actions { display: flex; gap: 8px; align-items: center; }
.brand { color: var(--ink); text-decoration: none; display: inline-flex; align-items: center; gap: 10px; font-weight: 800; font-size: 1.25rem; letter-spacing: -0.02em; }

.choices { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 20px; align-items: center; align-content: center; }
.choice {
  display: flex; flex-direction: column; gap: 6px; padding: clamp(14px, 3vw, 28px);
  color: var(--ink); text-decoration: none; border: 2px solid var(--line);
  transition: border-color 0.15s, box-shadow 0.15s, transform 0.08s;
}
.choice:hover, .choice:focus-visible { border-color: var(--ink); box-shadow: 0 3px 0 var(--ink); }
.choice:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.choice:active { transform: translateY(1px); }
.choice h2 { display: flex; align-items: center; gap: 8px; font-size: clamp(1.6rem, 4vw, 2.4rem); margin: 6px 0 0; }
.choice p { margin: 0; color: var(--ink-2); font-size: 1.05rem; }
.mini { width: 100%; height: 96px; pointer-events: none; }

@media (orientation: landscape) and (max-height: 500px) {
  .topbar { padding: 6px 0; }
  .choices { gap: 16px; }
  .choice { padding: 10px 16px; gap: 2px; }
  .mini { height: 64px; }
  .choice h2 { font-size: 1.6rem; }
  .choice p { font-size: 0.95rem; }
}
@media (max-width: 700px) and (orientation: portrait) {
  .choices { grid-template-columns: 1fr; }
}
</style>
