import { parsePitch, type Clef, type Duration, type Pitch } from '@/music/model'
import { generateNotes, type Rng } from '../reading/generator'
import { copySettings, DEFAULT_SETTINGS } from '../reading/settings'
import { VALUE_INFO, type RhythmSettings, type RhythmValue } from './settings'

export interface RhythmEvent {
  id: string
  value: RhythmValue
  duration: Duration
  dots: 0 | 1
  rest: boolean
  /** null pour un silence. */
  pitch: Pitch | null
  /** Début, en temps de noire depuis le début de l'exercice. */
  start: number
  /** Longueur en temps de noire. */
  beats: number
  /** Numéro de mesure (0…). */
  measure: number
}

export interface RhythmExercise {
  /** Temps par mesure (x/4). */
  beats: number
  measures: number
  clef: Clef
  events: RhythmEvent[]
}

/** Note écrite en mode « Do seul » : 3e interligne de la clé de Sol (pas de ligne supplémentaire). */
export const DO_PITCH: Pitch = parsePitch('C5')

/** Unités internes : la double croche (un temps = 4). */
const UNIT = 4

const units = (v: RhythmValue) => Math.round(VALUE_INFO[v].beats * UNIT)

/**
 * La valeur peut-elle commencer à `pos` (en doubles croches depuis le début de la mesure) ?
 * Règles d'écriture simple, sans syncope :
 * - une valeur plus courte qu'un temps reste dans son temps, calée sur sa propre durée ;
 * - les autres commencent sur un temps ; la blanche ne chevauche pas le milieu d'une mesure à 4 temps ;
 * - ronde et pause : une mesure à 4 temps entière.
 */
export function fitsAt(v: RhythmValue, pos: number, beats: number): boolean {
  const d = units(v)
  const room = beats * UNIT - pos
  if (d > room) return false
  if (d < UNIT) return pos % d === 0 && Math.floor(pos / UNIT) === Math.floor((pos + d - 1) / UNIT)
  if (pos % UNIT !== 0) return false
  if (d === 4 * UNIT) return pos === 0 && beats === 4
  if (d === 2 * UNIT && beats === 4) return pos % (2 * UNIT) === 0
  return true
}

/**
 * Remplissage possible depuis `gpos` (doubles croches depuis le début de l'exercice) ?
 * Silences : jamais en tout premier (on ne peut pas le mesurer sans tempo imposé), jamais deux d'affilée.
 */
function solver(values: RhythmValue[], beats: number, measures: number) {
  const perMeasure = beats * UNIT
  const total = perMeasure * measures
  const memo = new Map<string, boolean>()

  function candidates(gpos: number, prevRest: boolean): RhythmValue[] {
    const pos = gpos % perMeasure
    return values.filter((v) => {
      if (VALUE_INFO[v].rest && (gpos === 0 || prevRest)) return false
      return fitsAt(v, pos, beats)
    })
  }

  function can(gpos: number, prevRest: boolean): boolean {
    if (gpos === total) return true
    const key = `${gpos}|${prevRest}`
    const hit = memo.get(key)
    if (hit !== undefined) return hit
    const ok = candidates(gpos, prevRest).some((v) => can(gpos + units(v), VALUE_INFO[v].rest))
    memo.set(key, ok)
    return ok
  }

  /** Valeurs jouables à `gpos` qui laissent une fin possible. */
  function viable(gpos: number, prevRest: boolean): RhythmValue[] {
    return candidates(gpos, prevRest).filter((v) => can(gpos + units(v), VALUE_INFO[v].rest))
  }

  return { can, viable, total }
}

/** Les valeurs choisies permettent-elles d'écrire au moins un exercice ? */
export function canGenerate(s: Pick<RhythmSettings, 'values' | 'beats' | 'measures'>): boolean {
  return solver(s.values, s.beats, s.measures).can(0, false)
}

/** Les silences pèsent moitié moins que les notes : on lit surtout des notes. */
const REST_WEIGHT = 0.5

function weightedPick(rng: Rng, items: RhythmValue[]): RhythmValue {
  const w = items.map((v) => (VALUE_INFO[v].rest ? REST_WEIGHT : 1))
  let r = rng() * w.reduce((a, b) => a + b, 0)
  for (let i = 0; i < items.length; i++) {
    r -= w[i]
    if (r < 0) return items[i]
  }
  return items[items.length - 1]
}

let eventSeq = 0

/** Exercice à partir d'une suite de valeurs donnée (tests, illustrations). Hauteurs : dans l'ordre des notes, Do par défaut. */
export function buildExercise(
  beats: number,
  measures: number,
  values: RhythmValue[],
  opts: { pitches?: Pitch[]; clef?: Clef } = {},
): RhythmExercise {
  let t = 0
  let n = 0
  const events = values.map((v) => {
    const i = VALUE_INFO[v]
    const e: RhythmEvent = {
      id: `r${++eventSeq}`,
      value: v,
      duration: i.duration,
      dots: i.dots,
      rest: i.rest,
      pitch: i.rest ? null : (opts.pitches?.[n++] ?? DO_PITCH),
      start: t,
      beats: i.beats,
      measure: Math.floor(t / beats + 1e-6),
    }
    t += i.beats
    return e
  })
  return { beats, measures, clef: opts.clef ?? 'treble', events }
}

/** Hauteurs d'un exercice avec notes : marche par degrés conjoints ou tierces dans la tessiture par défaut de la clé. */
function walkPitches(clef: Clef, count: number, rng: Rng): Pitch[] {
  const settings = { ...copySettings(DEFAULT_SETTINGS), clefMode: clef, maxLeap: 2 }
  return generateNotes({ settings, count }, rng).map((n) => n.pitch)
}

/** Tire un exercice ; null si les valeurs choisies ne remplissent pas les mesures. */
export function generateExercise(s: RhythmSettings, rng: Rng = Math.random): RhythmExercise | null {
  const { viable, total } = solver(s.values, s.beats, s.measures)
  const values: RhythmValue[] = []
  let gpos = 0
  let prevRest = false
  while (gpos < total) {
    const options = viable(gpos, prevRest)
    if (!options.length) return null
    const v = weightedPick(rng, options)
    values.push(v)
    gpos += units(v)
    prevRest = VALUE_INFO[v].rest
  }
  const clef: Clef = s.pitches === 'bass' ? 'bass' : 'treble'
  const noteCount = values.filter((v) => !VALUE_INFO[v].rest).length
  const pitches = s.pitches === 'do' ? undefined : walkPitches(clef, noteCount, rng)
  return buildExercise(s.beats, s.measures, values, { pitches, clef })
}

/** Notes jouées (sans les silences), dans l'ordre. */
export function playedNotes(ex: RhythmExercise): RhythmEvent[] {
  return ex.events.filter((e) => !e.rest)
}

/** Longueur totale de l'exercice, en temps. */
export function exerciseBeats(ex: RhythmExercise): number {
  return ex.beats * ex.measures
}
