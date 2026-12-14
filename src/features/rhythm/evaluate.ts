/**
 * Évaluation d'un rythme tapé, sans tempo imposé.
 * Le tempo de l'élève est déduit de ses attaques (moindres carrés) ; chaque note est ensuite jugée sur sa place
 * (temps jusqu'à l'attaque suivante) et sur sa tenue (bouton relâché pendant les silences, tenu pendant les notes).
 */
import type { Step } from '@/music/model'
import { exerciseBeats, playedNotes, type RhythmExercise } from './generator'
import type { Tolerance } from './settings'

/** Un appui : instants en ms (horloge quelconque, monotone). `up` null tant que le bouton est tenu. */
export interface Press {
  step: Step
  down: number
  up: number | null
}

/**
 * - short / long : l'attaque suivante arrive trop tôt / trop tard (la note est trop courte / trop longue) ;
 * - held : bouton tenu pendant le silence qui suit ;
 * - released : bouton relâché bien avant la fin de la note ;
 * - pitch : mauvaise note (mode avec notes) ;
 * - missing : note pas jouée.
 */
export type Fault = 'short' | 'long' | 'held' | 'released' | 'pitch' | 'missing'

export interface NoteVerdict {
  ok: boolean
  faults: Fault[]
}

export interface Evaluation {
  ok: boolean
  /** Un verdict par note jouée de l'exercice (silences exclus), dans l'ordre. */
  verdicts: NoteVerdict[]
  /** Tempo de l'élève, en ms par temps ; null s'il est impossible à estimer. */
  msPerBeat: number | null
}

/** Écart relatif toléré sur la place des notes. */
export const TOLERANCE: Record<Tolerance, number> = { easy: 0.4, normal: 0.28, strict: 0.18 }

/** Part minimale de sa durée écrite pendant laquelle une note doit être tenue (les notes brèves peuvent être piquées). */
function holdMin(beats: number, t: number): number {
  return beats >= 1 ? 1 - 1.4 * t : 0.2
}

/** Tempo (ms par temps) déduit des appuis, rapprochés des premières notes de l'exercice. */
export function estimateMsPerBeat(ex: RhythmExercise, presses: Press[]): number | null {
  const notes = playedNotes(ex)
  const m = Math.min(presses.length, notes.length)
  if (m >= 2) {
    let sxy = 0
    let sxx = 0
    for (let i = 1; i < m; i++) {
      const x = notes[i].start - notes[0].start
      const y = presses[i].down - presses[0].down
      sxy += x * y
      sxx += x * x
    }
    const k = sxy / sxx
    return k > 0 ? k : null
  }
  if (m === 1 && presses[0].up !== null) {
    const k = (presses[0].up - presses[0].down) / notes[0].beats
    return k > 0 ? k : null
  }
  return null
}

export function evaluate(
  ex: RhythmExercise,
  presses: Press[],
  tolerance: Tolerance,
  opts: { checkPitch?: boolean } = {},
): Evaluation {
  const notes = playedNotes(ex)
  const n = notes.length
  const sorted = [...presses].sort((a, b) => a.down - b.down)
  const m = Math.min(sorted.length, n)
  const k = estimateMsPerBeat(ex, sorted)
  const t = TOLERANCE[tolerance]
  const lo = 1 / (1 + t)
  const hi = 1 + t
  const end = exerciseBeats(ex)

  const verdicts: NoteVerdict[] = notes.map((note, i) => {
    if (i >= m) return { ok: false, faults: ['missing'] }
    const faults: Fault[] = []
    const p = sorted[i]
    if (opts.checkPitch && note.pitch && p.step !== note.pitch.step) faults.push('pitch')
    const span = (i + 1 < n ? notes[i + 1].start : end) - note.start
    const rest = span - note.beats
    if (k !== null && i + 1 < m) {
      // place : temps écoulé jusqu'à l'attaque suivante, comparé à la valeur écrite (note + silence qui suit)
      const next = sorted[i + 1].down
      const spanMs = next - p.down
      const ratio = spanMs / (k * span)
      if (ratio < lo) faults.push('short')
      else if (ratio > hi) faults.push('long')
      // tenue : part de cet intervalle pendant laquelle le bouton est resté enfoncé
      const held = Math.min(spanMs, Math.max(0, (p.up ?? next) - p.down))
      const f = spanMs > 0 ? held / spanMs : 1
      const expected = note.beats / span
      if (rest > 0 && f > expected + (1 - expected) * 0.5) faults.push('held')
      if (f < holdMin(note.beats, t) * expected) faults.push('released')
    } else if (k !== null && p.up !== null) {
      // dernière note jouée : seule sa tenue est mesurable
      const ratio = (p.up - p.down) / (k * note.beats)
      if (ratio < holdMin(note.beats, t)) faults.push('short')
      else if (i === n - 1) {
        if (rest > 0 && ratio > (note.beats + rest * 0.5) / note.beats) faults.push('held')
        else if (rest === 0 && ratio > 1 + 2.5 * t) faults.push('long')
      }
    }
    return { ok: faults.length === 0, faults }
  })

  return { ok: sorted.length === n && verdicts.every((v) => v.ok), verdicts, msPerBeat: k }
}
