import type { LocationQuery } from 'vue-router'
import type { Duration } from '@/music/model'

/** Une valeur rythmique proposée : note ou silence, éventuellement pointée. */
export type RhythmValue = 'w' | 'hd' | 'h' | 'qd' | 'q' | '8' | '16' | 'wr' | 'hr' | 'qr' | '8r'

export interface RhythmValueInfo {
  value: RhythmValue
  label: string
  duration: Duration
  dots: 0 | 1
  rest: boolean
  /** Longueur en temps de noire. */
  beats: number
}

const info = (value: RhythmValue, label: string, duration: Duration, beats: number, dots: 0 | 1 = 0): RhythmValueInfo => ({
  value,
  label,
  duration,
  dots,
  rest: value.endsWith('r'),
  beats,
})

export const NOTE_VALUES: RhythmValueInfo[] = [
  info('w', 'Ronde', 'w', 4),
  info('hd', 'Blanche pointée', 'h', 3, 1),
  info('h', 'Blanche', 'h', 2),
  info('qd', 'Noire pointée', 'q', 1.5, 1),
  info('q', 'Noire', 'q', 1),
  info('8', 'Croche', '8', 0.5),
  info('16', 'Double croche', '16', 0.25),
]

export const REST_VALUES: RhythmValueInfo[] = [
  info('wr', 'Pause', 'w', 4),
  info('hr', 'Demi-pause', 'h', 2),
  info('qr', 'Soupir', 'q', 1),
  info('8r', 'Demi-soupir', '8', 0.5),
]

export const VALUE_INFO = Object.fromEntries([...NOTE_VALUES, ...REST_VALUES].map((v) => [v.value, v])) as Record<
  RhythmValue,
  RhythmValueInfo
>

const ORDER = [...NOTE_VALUES, ...REST_VALUES].map((v) => v.value)

function isValue(v: unknown): v is RhythmValue {
  return typeof v === 'string' && (ORDER as string[]).includes(v)
}

/** Notes jouées : un seul bouton Do, ou les sept notes sur une clé. */
export type RhythmPitches = 'do' | 'treble' | 'bass'

export const PITCH_OPTIONS: { value: RhythmPitches; label: string }[] = [
  { value: 'do', label: 'Do seul' },
  { value: 'treble', label: 'Clé de Sol' },
  { value: 'bass', label: 'Clé de Fa' },
]

function isPitches(v: unknown): v is RhythmPitches {
  return v === 'do' || v === 'treble' || v === 'bass'
}

/** Exigence : écart toléré entre le rythme tapé et le rythme écrit. */
export type Tolerance = 'easy' | 'normal' | 'strict'

export const TOLERANCE_OPTIONS: { value: Tolerance; label: string }[] = [
  { value: 'easy', label: 'Souple' },
  { value: 'normal', label: 'Normale' },
  { value: 'strict', label: 'Stricte' },
]

function isTolerance(v: unknown): v is Tolerance {
  return v === 'easy' || v === 'normal' || v === 'strict'
}

export const MEASURE_OPTIONS = [1, 2, 3, 4] as const
/** Temps par mesure (chiffrage x/4). */
export const BEAT_OPTIONS = [2, 3, 4] as const

const isMeasures = (v: unknown): v is number => typeof v === 'number' && (MEASURE_OPTIONS as readonly number[]).includes(v)
const isBeats = (v: unknown): v is number => typeof v === 'number' && (BEAT_OPTIONS as readonly number[]).includes(v)

export interface RhythmSettings {
  /** Mesures par exercice. */
  measures: number
  /** Temps par mesure, à la noire (2/4, 3/4, 4/4). */
  beats: number
  /** Valeurs utilisées, dans l'ordre de NOTE_VALUES puis REST_VALUES. */
  values: RhythmValue[]
  pitches: RhythmPitches
  tolerance: Tolerance
}

export const DEFAULT_RHYTHM_SETTINGS: RhythmSettings = {
  measures: 2,
  beats: 4,
  values: ['h', 'q', '8', 'qr'],
  pitches: 'do',
  tolerance: 'normal',
}

export function copyRhythmSettings(s: RhythmSettings): RhythmSettings {
  return { ...s, values: [...s.values] }
}

/** Valeurs dédoublonnées, dans l'ordre canonique. */
export function normalizeValues(values: readonly unknown[]): RhythmValue[] {
  return ORDER.filter((v) => values.includes(v))
}

/** Réglages depuis une valeur brute (JSON relu) ; tout champ absent ou invalide → défaut. */
export function parseRhythmSettings(raw: unknown): RhythmSettings {
  const s = copyRhythmSettings(DEFAULT_RHYTHM_SETTINGS)
  if (!raw || typeof raw !== 'object') return s
  const o = raw as Record<string, unknown>
  if (isMeasures(o.measures)) s.measures = o.measures
  if (isBeats(o.beats)) s.beats = o.beats
  if (Array.isArray(o.values)) {
    const v = normalizeValues(o.values.filter(isValue))
    if (v.length) s.values = v
  }
  if (isPitches(o.pitches)) s.pitches = o.pitches
  if (isTolerance(o.tolerance)) s.tolerance = o.tolerance
  return s
}

const STORAGE_KEY = 'sheet-music:rhythm-settings'

export function loadRhythmSettings(): RhythmSettings {
  try {
    return parseRhythmSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'))
  } catch {
    return copyRhythmSettings(DEFAULT_RHYTHM_SETTINGS)
  }
}

export function saveRhythmSettings(s: RhythmSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s))
  } catch {
    /* stockage indisponible : on ignore */
  }
}

/** Paramètres d'URL d'une partie. */
export function rhythmToQuery(s: RhythmSettings): Record<string, string> {
  return { m: String(s.measures), ts: String(s.beats), v: s.values.join(','), p: s.pitches, tol: s.tolerance }
}

function first(v: LocationQuery[string] | undefined): string | undefined {
  const x = Array.isArray(v) ? v[0] : v
  return typeof x === 'string' ? x : undefined
}

/** Relit une URL ; tout paramètre absent ou invalide est remplacé par `fallback`. */
export function rhythmFromQuery(q: LocationQuery, fallback: RhythmSettings): RhythmSettings {
  const m = Number(first(q.m))
  const ts = Number(first(q.ts))
  const v = normalizeValues((first(q.v) ?? '').split(',').filter(isValue))
  const p = first(q.p)
  const tol = first(q.tol)
  return {
    measures: isMeasures(m) ? m : fallback.measures,
    beats: isBeats(ts) ? ts : fallback.beats,
    values: v.length ? v : [...fallback.values],
    pitches: isPitches(p) ? p : fallback.pitches,
    tolerance: isTolerance(tol) ? tol : fallback.tolerance,
  }
}

/** « 2 mesures à 4 temps · Do seul » */
export function rhythmSummary(s: RhythmSettings): string {
  const notes = PITCH_OPTIONS.find((o) => o.value === s.pitches)?.label ?? ''
  return `${s.measures} mesure${s.measures > 1 ? 's' : ''} à ${s.beats} temps · ${notes}`
}
