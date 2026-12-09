<script setup lang="ts">
/**
 * Modale « Notes travaillées » : tessiture par clé (mini-portées + ▲▼, la plus aiguë au-dessus de la plus grave),
 * accords, saut max et durée. Le contenu défile quand il dépasse l'écran ; « Valider » reste visible.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { mdiAlertCircleOutline, mdiChevronDown, mdiChevronUp, mdiClose, mdiInfinity } from '@mdi/js'
import { parsePitch, SOLFEGE, type Clef, type Pitch } from '@/music/model'
import PitchPickerStaff from '@/music/render/PitchPickerStaff.vue'
import {
  CHORD_MODES,
  CHORD_SIZE_MAX,
  CHORD_SIZE_MIN,
  chordSizeLabel,
  copySettings,
  DURATION_STEPS,
  durationLabel,
  LEAP_OPTIONS,
  playedClefs,
  type ReadingSettings,
} from '../settings'
import { maxChordSize } from '../generator'
import { canNudge, nudge, stepLimits, type Bound } from '../rangeEdit'

const props = defineProps<{ modelValue: boolean; settings: ReadingSettings }>()
const emit = defineEmits<{ 'update:modelValue': [boolean]; apply: [ReadingSettings] }>()

// copie de travail : rien n'est appliqué avant « Valider »
const draft = ref(copySettings(props.settings))
watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      draft.value = copySettings(props.settings)
      if (Number.isFinite(draft.value.duration)) lastTimed.value = draft.value.duration
    }
  },
)

// Durée : curseur à crans (30 s → 5 min) + bouton « sans limite »
const lastTimed = ref(Number.isFinite(props.settings.duration) ? props.settings.duration : 60)
const unlimited = computed(() => !Number.isFinite(draft.value.duration))
const durIndex = computed({
  get: () => Math.max(0, DURATION_STEPS.indexOf(lastTimed.value)),
  set: (i: number) => {
    lastTimed.value = DURATION_STEPS[i]
    draft.value.duration = lastTimed.value // toucher le curseur repasse en partie chronométrée
  },
})
function toggleUnlimited() {
  draft.value.duration = unlimited.value ? lastTimed.value : Infinity
}

// Accords : nombre de notes (curseur à deux poignées), écart, cohérence
const chordsOn = computed(() => draft.value.chords.mode !== 'off')
const chordSize = computed({
  get: () => [draft.value.chords.minNotes, draft.value.chords.maxNotes],
  set: ([min, max]: number[]) => {
    draft.value.chords.minNotes = Math.min(min, max)
    draft.value.chords.maxNotes = Math.max(min, max)
  },
})
/** Plus grand accord possible avec la tessiture et l'écart choisis (≤ max réglé). */
const chordLimit = computed(() => (chordsOn.value ? maxChordSize(draft.value) : CHORD_SIZE_MAX))
const chordWarning = computed(() => {
  if (!chordsOn.value || chordLimit.value >= draft.value.chords.maxNotes) return ''
  if (!chordLimit.value) return 'Aucun accord possible avec ces tessitures et cet écart : il n’y aura que des notes isolées.'
  return `Avec ces tessitures et cet écart, ${chordLimit.value} notes au plus par accord.`
})

// v-slider ne transmet ni nom ni valeur lisible aux poignées (role=slider) : on les pose nous-mêmes
const durBox = ref<HTMLElement>()
const sizeBox = ref<HTMLElement>()
watch(
  [durBox, lastTimed, sizeBox, chordSize],
  () => {
    const thumb = durBox.value?.querySelector('[role="slider"]')
    thumb?.setAttribute('aria-label', 'Durée de la partie')
    thumb?.setAttribute('aria-valuetext', durationLabel(lastTimed.value))
    const [lo, hi] = sizeBox.value?.querySelectorAll('[role="slider"]') ?? []
    lo?.setAttribute('aria-label', 'Nombre de notes minimum par accord')
    lo?.setAttribute('aria-valuetext', `${chordSize.value[0]} notes`)
    hi?.setAttribute('aria-label', 'Nombre de notes maximum par accord')
    hi?.setAttribute('aria-valuetext', `${chordSize.value[1]} notes`)
  },
  { flush: 'post' },
)

const CLEF_NAMES: Record<Clef, string> = { treble: 'Sol', bass: 'Fa' }
/** Ordre d'affichage : la plus aiguë au-dessus de la plus grave. */
const BOUNDS: Bound[] = ['high', 'low']
const BOUND_NAMES: Record<Bound, string> = { high: 'aiguë', low: 'grave' }
const clefs = computed(() => playedClefs(draft.value.clefMode))

const solfege = (p: string) => {
  const { step, octave } = parsePitch(p)
  return `${SOLFEGE[step]}${octave}`
}
function setPitch(clef: Clef, bound: Bound, p: Pitch) {
  draft.value.ranges[clef][bound] = `${p.step}${p.octave}`
}
function step(clef: Clef, bound: Bound, delta: 1 | -1) {
  draft.value.ranges[clef] = nudge(clef, draft.value.ranges[clef], bound, delta)
}

function close() {
  emit('update:modelValue', false)
}
function apply() {
  emit('apply', copySettings(draft.value))
  close()
}

// Mobile paysage (peu de hauteur) : plein écran
const short = ref(false)
let mq: MediaQueryList | undefined
const onMq = () => (short.value = !!mq?.matches)
onMounted(() => {
  mq = window.matchMedia('(max-height: 500px)')
  onMq()
  mq.addEventListener('change', onMq)
})
onBeforeUnmount(() => mq?.removeEventListener('change', onMq))
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    :fullscreen="short"
    :max-width="short ? undefined : 760"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="range-dialog card" :class="{ short }" role="dialog" aria-labelledby="range-title">
      <header class="head">
        <h2 id="range-title">Notes travaillées</h2>
        <button class="bos-btn small round" type="button" aria-label="Annuler" @click="close">
          <v-icon :icon="mdiClose" size="18" />
        </button>
      </header>

      <div class="body">
        <div class="grid" :style="{ '--clefs': clefs.length }">
          <span class="corner" />
          <span v-for="(bound, bi) in BOUNDS" :key="bound" class="kicker row-head" :style="{ '--row': bi + 2 }">
            plus {{ BOUND_NAMES[bound] }}
          </span>
          <template v-for="(clef, ci) in clefs" :key="clef">
            <span class="clef-name" :style="{ '--col': ci + 2 }">Clé de {{ CLEF_NAMES[clef] }}</span>
            <div
              v-for="(bound, bi) in BOUNDS"
              :key="bound"
              class="pick"
              :style="{ '--col': ci + 2, '--row': bi + 2 }"
            >
              <div class="staff">
                <PitchPickerStaff
                  :clef="clef"
                  :pitch="parsePitch(draft.ranges[clef][bound])"
                  v-bind="stepLimits(clef, draft.ranges[clef], bound)"
                  @update:pitch="setPitch(clef, bound, $event)"
                />
              </div>
              <div class="arrows">
                <button
                  class="bos-btn small arrow"
                  type="button"
                  :aria-label="`Monter la note ${BOUND_NAMES[bound]} (${CLEF_NAMES[clef]})`"
                  :disabled="!canNudge(clef, draft.ranges[clef], bound, 1)"
                  @click="step(clef, bound, 1)"
                >
                  <v-icon :icon="mdiChevronUp" size="18" />
                </button>
                <button
                  class="bos-btn small arrow"
                  type="button"
                  :aria-label="`Descendre la note ${BOUND_NAMES[bound]} (${CLEF_NAMES[clef]})`"
                  :disabled="!canNudge(clef, draft.ranges[clef], bound, -1)"
                  @click="step(clef, bound, -1)"
                >
                  <v-icon :icon="mdiChevronDown" size="18" />
                </button>
              </div>
              <div class="val">
                <span class="kicker bound">{{ BOUND_NAMES[bound] }}</span>
                <b class="name mono">{{ solfege(draft.ranges[clef][bound]) }}</b>
              </div>
            </div>
          </template>
        </div>

        <div class="options">
          <div class="row" role="radiogroup" aria-label="Accords">
            <span class="kicker">Accords</span>
            <button
              v-for="m in CHORD_MODES"
              :key="m.value"
              type="button"
              role="radio"
              class="chip"
              :class="{ active: draft.chords.mode === m.value }"
              :aria-checked="draft.chords.mode === m.value"
              @click="draft.chords.mode = m.value"
            >
              {{ m.label }}
            </button>
          </div>

          <template v-if="chordsOn">
            <div ref="sizeBox" class="row">
              <span class="kicker">Notes</span>
              <v-range-slider
                v-model="chordSize"
                class="slider"
                :min="CHORD_SIZE_MIN"
                :max="CHORD_SIZE_MAX"
                :step="1"
                show-ticks="always"
                tick-size="4"
                color="primary"
                track-color="line"
                density="compact"
                hide-details
              />
              <b class="slider-val mono" aria-live="polite">{{ chordSizeLabel(draft.chords) }}</b>
            </div>
            <div class="row" role="radiogroup" aria-label="Écart max entre deux notes voisines de l'accord">
              <span class="kicker">Écart max</span>
              <button
                v-for="o in LEAP_OPTIONS"
                :key="o.label"
                type="button"
                role="radio"
                class="chip"
                :class="{ active: draft.chords.maxGap === o.value }"
                :aria-checked="draft.chords.maxGap === o.value"
                @click="draft.chords.maxGap = o.value"
              >
                {{ o.label }}
              </button>
            </div>
            <div class="row" role="radiogroup" aria-label="Type d'accords">
              <span class="kicker">Type</span>
              <button
                type="button"
                role="radio"
                class="chip"
                :class="{ active: draft.chords.coherent }"
                :aria-checked="draft.chords.coherent"
                @click="draft.chords.coherent = true"
              >
                Cohérents
              </button>
              <button
                type="button"
                role="radio"
                class="chip"
                :class="{ active: !draft.chords.coherent }"
                :aria-checked="!draft.chords.coherent"
                @click="draft.chords.coherent = false"
              >
                Libres
              </button>
              <span class="hint">
                {{ draft.chords.coherent ? 'accords parfaits et de septième' : 'notes au hasard, dissonances comprises' }}
              </span>
            </div>
            <p class="note">
              Réponds de la note la plus grave à la plus aiguë ; une note ratée, on passe à celle du dessus.
            </p>
            <p v-if="chordWarning" class="warn" role="status">
              <v-icon :icon="mdiAlertCircleOutline" size="16" /> {{ chordWarning }}
            </p>
          </template>

          <div v-if="draft.chords.mode !== 'only'" class="row" role="radiogroup" aria-label="Saut max">
            <span class="kicker">Saut max</span>
            <button
              v-for="o in LEAP_OPTIONS"
              :key="o.label"
              type="button"
              role="radio"
              class="chip"
              :class="{ active: draft.maxLeap === o.value }"
              :aria-checked="draft.maxLeap === o.value"
              @click="draft.maxLeap = o.value"
            >
              {{ o.label }}
            </button>
          </div>

          <div ref="durBox" class="row duration" :class="{ off: unlimited }">
            <span class="kicker">Durée</span>
            <v-slider
              v-model="durIndex"
              class="slider"
              :min="0"
              :max="DURATION_STEPS.length - 1"
              :step="1"
              show-ticks="always"
              tick-size="4"
              color="primary"
              track-color="line"
              density="compact"
              hide-details
            />
            <b class="slider-val mono" aria-live="polite">{{ unlimited ? '∞' : durationLabel(draft.duration) }}</b>
            <button
              type="button"
              class="chip infinite"
              :class="{ active: unlimited }"
              :aria-pressed="unlimited"
              title="Sans limite de temps : pas de record"
              @click="toggleUnlimited"
            >
              <v-icon :icon="mdiInfinity" size="18" /> Sans limite
            </button>
          </div>
          <p v-if="unlimited" class="note">Sans limite de temps, aucun record n'est enregistré.</p>
        </div>
      </div>

      <footer class="foot">
        <button class="bos-btn primary validate" type="button" @click="apply">Valider</button>
      </footer>
    </div>
  </v-dialog>
</template>

<style scoped>
/* Colonne : en-tête et pied fixes, corps qui défile quand il dépasse l'écran */
.range-dialog {
  display: flex; flex-direction: column; min-height: 0; max-height: 100%; overflow: hidden;
  color: var(--ink); background: var(--card);
}
.range-dialog.short { height: 100%; border-radius: 0; }
.head { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 14px 18px 8px; }
.head h2 { font-size: 1.3rem; }
.body {
  flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  display: flex; flex-direction: column; gap: 12px; padding: 2px 18px 12px;
}
.foot {
  flex: none; display: flex; justify-content: flex-end; padding: 10px 18px 16px;
  border-top: 1.5px solid var(--line);
}
.short .head {
  padding: max(6px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) 4px max(14px, env(safe-area-inset-left));
}
.short .head h2 { font-size: 1.1rem; }
.short .body { gap: 8px; padding: 0 max(14px, env(safe-area-inset-right)) 8px max(14px, env(safe-area-inset-left)); }
.short .foot {
  padding: 6px max(14px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left));
}

/* Tessitures : une colonne par clé, la plus aiguë au-dessus de la plus grave */
.grid {
  display: grid; grid-template-columns: auto repeat(var(--clefs), minmax(0, 1fr)); align-items: center; gap: 4px 16px;
}
.corner { grid-row: 1; grid-column: 1; }
.row-head { grid-column: 1; grid-row: var(--row); }
.clef-name { grid-row: 1; grid-column: var(--col); font-weight: 800; text-align: center; }
.pick {
  grid-row: var(--row); grid-column: var(--col);
  display: flex; align-items: center; justify-content: center; gap: 8px; height: 120px;
}
.short .pick { height: 96px; }
.staff { flex: 1; min-width: 90px; max-width: 150px; height: 100%; }
.arrows { display: flex; flex-direction: column; gap: 6px; }
.bos-btn.arrow { min-height: 30px; width: 40px; padding: 0; }
.val { display: flex; flex-direction: column; gap: 2px; }
.bound { display: none; }
.name { min-width: 3.2em; font-size: 1.05rem; }

/* Portrait étroit (téléphone) : chaque clé l'une sous l'autre, aiguë puis grave */
@media (max-width: 560px) {
  .head { padding: 12px 14px 6px; }
  .body { padding: 2px 14px 10px; }
  .foot { padding: 10px 14px 14px; }
  .grid { grid-template-columns: minmax(0, 1fr); gap: 2px; }
  .corner, .row-head { display: none; }
  .clef-name, .pick { grid-row: auto; grid-column: auto; }
  .clef-name { text-align: left; margin-top: 4px; }
  .pick { height: 100px; justify-content: flex-start; }
  .staff { min-width: 0; max-width: 170px; }
  .bound { display: block; }
}

/* Options : une ligne par réglage, libellé aligné à gauche */
.options { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.short .options { gap: 6px; }
.row { display: flex; align-items: center; gap: 4px 6px; flex-wrap: wrap; min-width: 0; }
.row .kicker { margin-right: 4px; min-width: 6.2em; }
.chip {
  min-height: 34px; padding: 0 10px; border-radius: 999px; border: 1.5px solid var(--line);
  background: var(--paper); color: var(--ink); font: inherit; font-size: 0.88rem; font-weight: 600; cursor: pointer;
}
.chip.active { border-color: var(--ink); background: var(--ink); color: var(--paper); }
.chip:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.hint { color: var(--ink-2); font-size: 0.85rem; margin-left: 4px; }
.slider { flex: 1; min-width: 120px; margin: 0 12px 0 6px; }
.slider :deep(.v-slider-track__tick) { background-color: var(--ink-2); opacity: 0.55; }
.slider :deep(.v-slider-track__tick--filled) { background-color: rgb(var(--v-theme-on-primary)); opacity: 0.9; }
.slider-val { min-width: 5.6em; text-align: right; font-size: 0.95rem; }
.duration.off .slider { opacity: 0.4; }
.duration.off .slider-val { font-size: 1.2rem; }
.chip.infinite { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.note { margin: 0; color: var(--ink-2); font-size: 0.85rem; }
.warn {
  margin: 0; display: flex; align-items: center; gap: 6px; font-size: 0.85rem; font-weight: 600; color: var(--bad);
}
.validate { min-width: 130px; }
.short .validate { min-height: 40px; }
</style>
