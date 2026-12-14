import { reactive } from 'vue'
import type { Step } from '@/music/model'
import type { Rng } from '../reading/generator'
import { generateExercise, playedNotes, type RhythmExercise } from './generator'
import { estimateMsPerBeat, evaluate, type Evaluation, type Press } from './evaluate'
import { copyRhythmSettings, DEFAULT_RHYTHM_SETTINGS, type RhythmSettings } from './settings'

/** ready : on attend le premier appui ; recording : l'élève joue ; review : verdict et relecture du bon rythme. */
export type RhythmPhase = 'ready' | 'recording' | 'review'

/** Tempo de relecture quand celui de l'élève est inconnu. */
export const DEFAULT_BPM = 72
export const MIN_BPM = 40
export const MAX_BPM = 160

/** Attente minimale après la dernière note attendue avant de clore un essai incomplet. */
const IDLE_MS = 1500

/**
 * État d'une série de lecture rythmique (une instance par partie : RhythmGameView en crée une, les tests aussi).
 * Les instants sont en ms, sur l'horloge de l'appelant (performance.now / timeStamp des événements).
 */
export function createRhythmGame() {
  const state = reactive({
    settings: copyRhythmSettings(DEFAULT_RHYTHM_SETTINGS),
    exercise: null as RhythmExercise | null,
    phase: 'ready' as RhythmPhase,
    presses: [] as Press[],
    evaluation: null as Evaluation | null,
    /** Exercices terminés / réussis, série de réussites en cours. */
    done: 0,
    correct: 0,
    streak: 0,
    exerciseNo: 0,
  })
  let rng: Rng = Math.random

  const noteCount = () => (state.exercise ? playedNotes(state.exercise).length : 0)

  function setup(settings: RhythmSettings, random: Rng = Math.random) {
    rng = random
    Object.assign(state, { settings: copyRhythmSettings(settings), done: 0, correct: 0, streak: 0, exerciseNo: 0 })
    next()
  }

  /** Exercice suivant (nouvelles mesures). */
  function next() {
    state.exercise = generateExercise(state.settings, rng)
    state.phase = 'ready'
    state.presses = []
    state.evaluation = null
    state.exerciseNo++
  }

  /** Appui ; renvoie l'indice de la note jouée, ou null si l'appui est ignoré. */
  function press(step: Step, at: number): number | null {
    if (state.phase === 'review' || !state.exercise) return null
    if (state.presses.length >= noteCount()) return null
    state.phase = 'recording'
    state.presses.push({ step, down: at, up: null })
    return state.presses.length - 1
  }

  /** Relâchement du dernier appui encore tenu sur cette note ; clôt l'essai après la dernière note. */
  function release(step: Step, at: number) {
    if (state.phase !== 'recording') return
    for (let i = state.presses.length - 1; i >= 0; i--) {
      const p = state.presses[i]
      if (p.up === null && p.step === step) {
        p.up = Math.max(at, p.down)
        break
      }
    }
    if (state.presses.length >= noteCount() && state.presses.every((p) => p.up !== null)) finish()
  }

  /**
   * Instant après lequel un essai incomplet est clos (une note oubliée) : bien après l'attaque attendue de la note suivante,
   * au tempo estimé jusque-là. null tant qu'une note est tenue ou avant le premier appui.
   */
  function idleDeadline(): number | null {
    const ex = state.exercise
    if (state.phase !== 'recording' || !ex || state.presses.some((p) => p.up === null)) return null
    const notes = playedNotes(ex)
    const m = state.presses.length
    const k = Math.min(2000, Math.max(250, estimateMsPerBeat(ex, state.presses) ?? 1000))
    const last = state.presses[m - 1]
    const due = last.down + k * (notes[m].start - notes[m - 1].start)
    return Math.max(last.up ?? last.down, due) + Math.max(IDLE_MS, 1.5 * k)
  }

  function tick(now: number) {
    const deadline = idleDeadline()
    if (deadline !== null && now >= deadline) finish()
  }

  function finish() {
    if (state.phase !== 'recording' || !state.exercise) return
    const ev = evaluate(state.exercise, state.presses, state.settings.tolerance, {
      checkPitch: state.settings.pitches !== 'do',
    })
    state.evaluation = ev
    state.done++
    if (ev.ok) {
      state.correct++
      state.streak++
    } else state.streak = 0
    state.phase = 'review'
  }

  /** Tempo de relecture : celui de l'élève, borné. */
  function playbackBpm(): number {
    const k = state.evaluation?.msPerBeat
    if (!k) return DEFAULT_BPM
    return Math.round(Math.min(MAX_BPM, Math.max(MIN_BPM, 60_000 / k)))
  }

  return { state, setup, next, press, release, tick, idleDeadline, finish, playbackBpm }
}

export type RhythmGame = ReturnType<typeof createRhythmGame>
