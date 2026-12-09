import { computed, reactive } from 'vue'
import type { Clef, Pitch, Step } from '@/music/model'
import { generateItems, type ExerciseItem, type Rng } from './generator'
import { copySettings, DEFAULT_SETTINGS, type ReadingSettings } from './settings'
import { getBestScore, saveBestScore } from './bestScores'


export type NoteStatus = 'pending' | 'correct' | 'wrong'
export interface PageNote {
  id: string
  clef: Clef
  pitch: Pitch
  status: NoteStatus
}
/** Une colonne du ruban : une note isolée ou un accord (notes de la plus grave à la plus aiguë). */
export interface PageItem {
  id: string
  notes: PageNote[]
}
export type Phase = 'idle' | 'playing' | 'finished'

export interface AnswerResult {
  ok: boolean
  note: PageNote
  /** Colonne de la note répondue. */
  item: PageItem
  index: number
  /** La colonne est terminée (dernière note de l'accord, ou note isolée) : le curseur est passé à la suivante. */
  done: boolean
}

/** Nombre de colonnes générées d'avance devant le curseur (ruban défilant). */
export const LOOKAHEAD = 24

let noteSeq = 0
let itemSeq = 0

/**
 * État d'une partie de lecture (state local, réactivité Vue — pas de lib de store).
 * Une instance par partie : GameView en crée une, les tests aussi.
 */
export function createReadingGame() {
  const state = reactive({
    settings: copySettings(DEFAULT_SETTINGS),
    phase: 'idle' as Phase,
    /** Ruban : les colonnes déjà jouées restent (couleur), de nouvelles sont ajoutées au fil de l'eau. */
    items: [] as PageItem[],
    /** Colonne courante. */
    cursor: 0,
    /** Note courante dans la colonne (accord : de la plus grave à la plus aiguë). */
    sub: 0,
    correct: 0,
    wrong: 0,
    score: 0,
    endsAt: 0,
    startedAt: 0,
    /** Temps joué (ms), mis à jour à chaque tick ; sert aux notes/min en mode sans limite. */
    elapsedMs: 0,
    remainingMs: DEFAULT_SETTINGS.duration * 1000,
    bestBefore: 0,
    newRecord: false,
  })
  let history: ExerciseItem[] = []
  let rng: Rng = Math.random

  const currentItem = computed<PageItem | undefined>(() => state.items[state.cursor])
  const currentNote = computed<PageNote | undefined>(() => currentItem.value?.notes[state.sub])
  const accuracy = computed(() => {
    const n = state.correct + state.wrong
    return n ? Math.round((100 * state.correct) / n) : 0
  })
  /** Objectif de la jauge : le record (selon les réglages), 30 par défaut. */
  const target = computed(() => Math.max(state.bestBefore, 30))
  /** Durée de la partie en cours, en ms (Infinity : sans limite). */
  const durationMs = computed(() => state.settings.duration * 1000)

  function ensureAhead() {
    const missing = LOOKAHEAD - (state.items.length - state.cursor)
    if (missing <= 0) return
    const fresh = generateItems({ settings: state.settings, count: missing, previous: history.slice(-4) }, rng)
    history = [...history.slice(-4), ...fresh]
    state.items.push(
      ...fresh.map((item) => ({
        id: `i${++itemSeq}`,
        notes: item.map((n) => ({ ...n, id: `n${++noteSeq}`, status: 'pending' as NoteStatus })),
      })),
    )
  }

  function setup(settings: ReadingSettings, random: Rng = Math.random) {
    Object.assign(state, {
      settings,
      items: [],
      cursor: 0,
      sub: 0,
      phase: 'idle',
      correct: 0,
      wrong: 0,
      score: 0,
      endsAt: 0,
      startedAt: 0,
      elapsedMs: 0,
      remainingMs: settings.duration * 1000,
      newRecord: false,
      bestBefore: getBestScore(settings),
    })
    history = []
    rng = random
    ensureAhead()
  }

  function start(now = Date.now()) {
    state.phase = 'playing'
    state.startedAt = now
    state.elapsedMs = 0
    state.endsAt = now + durationMs.value
    state.remainingMs = durationMs.value
  }

  /** Fin de partie : au bout du temps, ou à la demande (mode sans limite). */
  function finish(now = Date.now()) {
    if (state.phase === 'finished') return
    if (state.phase === 'playing') state.elapsedMs = Math.min(durationMs.value, now - state.startedAt)
    state.phase = 'finished'
    state.remainingMs = 0
    state.newRecord = saveBestScore(state.settings, state.score)
  }

  function tick(now = Date.now()) {
    if (state.phase !== 'playing') return
    state.elapsedMs = Math.min(durationMs.value, now - state.startedAt)
    state.remainingMs = Math.max(0, state.endsAt - now)
    if (state.remainingMs === 0) finish(now)
  }

  /** Répond à la note courante ; dans un accord, juste ou faux, on passe à la note au-dessus. */
  function answer(step: Step): AnswerResult | null {
    if (state.phase !== 'playing') return null
    const item = state.items[state.cursor]
    const note = item?.notes[state.sub]
    if (!note) return null
    const ok = note.pitch.step === step
    note.status = ok ? 'correct' : 'wrong'
    if (ok) {
      state.correct++
      state.score++
    } else {
      state.wrong++
      state.score = Math.max(0, state.score - 1)
    }
    const index = state.cursor
    const done = state.sub + 1 >= item.notes.length
    if (done) {
      state.cursor++
      state.sub = 0
      ensureAhead()
    } else state.sub++
    return { ok, note, item, index, done }
  }

  return { state, currentItem, currentNote, accuracy, target, durationMs, setup, start, tick, answer, finish }
}

export type ReadingGame = ReturnType<typeof createReadingGame>
