import { diatonicIndex, fromDiatonicIndex, parsePitch, type Clef, type Pitch } from '@/music/model'
import { CHORD_SIZE_MIN, type ClefMode, type ReadingSettings } from './settings'

export interface ExerciseNote {
  clef: Clef
  pitch: Pitch
}

/** Une colonne du ruban : une note isolée, ou un accord (notes de la plus grave à la plus aiguë). */
export type ExerciseItem = ExerciseNote[]

export type Rng = () => number

/** RNG déterministe (mulberry32) pour les tests. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const MAX_SAME_CLEF_RUN = 3

function pickInt(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1))
}

function pick<T>(rng: Rng, items: T[]): T {
  return items[Math.floor(rng() * items.length)]
}

function shuffle<T>(rng: Rng, items: T[]): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function rangeIndexes(settings: ReadingSettings, clef: Clef): [number, number] {
  const r = settings.ranges[clef]
  return [diatonicIndex(parsePitch(r.low)), diatonicIndex(parsePitch(r.high))]
}

// ---------- notes isolées ----------

/** Note suivante de la marche aléatoire, vu les notes de référence précédentes. */
function nextNote(settings: ReadingSettings, history: ExerciseNote[], rng: Rng): ExerciseNote {
  const { clefMode, maxLeap } = settings
  const last = history[history.length - 1]
  let clef: Clef
  if (clefMode !== 'both') {
    clef = clefMode
  } else {
    const run = trailingRun(history)
    if (last && run >= MAX_SAME_CLEF_RUN) clef = last.clef === 'treble' ? 'bass' : 'treble'
    else clef = rng() < 0.5 ? 'treble' : 'bass'
  }

  const [lo, hi] = rangeIndexes(settings, clef)
  let min = lo
  let max = hi
  const prevIdx = last && last.clef === clef ? diatonicIndex(last.pitch) : undefined
  if (prevIdx !== undefined && Number.isFinite(maxLeap)) {
    min = Math.max(lo, prevIdx - maxLeap)
    max = Math.min(hi, prevIdx + maxLeap)
  }

  let idx = pickInt(rng, min, max)
  if (prevIdx !== undefined && idx === prevIdx) {
    // décale d'un cran (dans la tessiture) pour éviter la répétition
    idx = idx + 1 <= max ? idx + 1 : idx - 1
  }
  return { clef, pitch: fromDiatonicIndex(idx) }
}

/**
 * Génère `count` notes en marche aléatoire, en continuant depuis `previous` si fourni.
 * - tessiture (par clé) et saut max selon les réglages ;
 * - jamais deux fois la même note d'affilée ;
 * - en mode Sol + Fa, clé tirée au hasard (au plus 3 d'affilée sur la même) ; changer de clé = départ libre.
 */
export function generateNotes(
  opts: { settings: ReadingSettings; count: number; previous?: ExerciseNote[] },
  rng: Rng = Math.random,
): ExerciseNote[] {
  const history: ExerciseNote[] = [...(opts.previous ?? [])]
  const out: ExerciseNote[] = []
  for (let i = 0; i < opts.count; i++) {
    const note = nextNote(opts.settings, history, rng)
    history.push(note)
    out.push(note)
  }
  return out
}

function trailingRun(history: ExerciseNote[]): number {
  if (!history.length) return 0
  const clef = history[history.length - 1].clef
  let n = 0
  for (let i = history.length - 1; i >= 0 && history[i].clef === clef; i--) n++
  return n
}

// ---------- accords ----------

/** Où poser l'accord : sur une portée, ou à cheval sur les deux (au moins une note sur chacune). */
type Zone = Clef | 'both'

/** Position candidate : index diatonique et portée où l'écrire. */
interface Slot {
  index: number
  clef: Clef
}

const MIDDLE_C = diatonicIndex({ step: 'C', octave: 4 })

/** Positions jouables d'une zone, de la plus grave à la plus aiguë. */
function slotsFor(settings: ReadingSettings, zone: Zone): Slot[] {
  if (zone !== 'both') {
    const [lo, hi] = rangeIndexes(settings, zone)
    return Array.from({ length: hi - lo + 1 }, (_, i) => ({ index: lo + i, clef: zone }))
  }
  const [tl, th] = rangeIndexes(settings, 'treble')
  const [bl, bh] = rangeIndexes(settings, 'bass')
  const out: Slot[] = []
  for (let i = Math.min(tl, bl); i <= Math.max(th, bh); i++) {
    const inTreble = i >= tl && i <= th
    const inBass = i >= bl && i <= bh
    // dans les deux tessitures : comme au piano, en Sol à partir du do central
    if (inTreble && inBass) out.push({ index: i, clef: i >= MIDDLE_C ? 'treble' : 'bass' })
    else if (inTreble) out.push({ index: i, clef: 'treble' })
    else if (inBass) out.push({ index: i, clef: 'bass' })
  }
  return out
}

function zonesFor(clefMode: ClefMode): Zone[] {
  return clefMode === 'both' ? ['treble', 'bass', 'both'] : [clefMode]
}

/** Zones à essayer, la préférée d'abord (Sol + Fa : 40 % à cheval, 30 % sur chaque portée). */
function orderedZones(clefMode: ClefMode, rng: Rng): Zone[] {
  if (clefMode !== 'both') return [clefMode]
  const r = rng()
  const first: Zone = r < 0.4 ? 'both' : r < 0.7 ? 'treble' : 'bass'
  return [first, ...shuffle(rng, zonesFor(clefMode).filter((z) => z !== first))]
}

/**
 * Classes de hauteur d'un accord cohérent (0 = do … 6 = si) : accord parfait ou de septième sur un degré
 * de do majeur (notes naturelles : le jeu ne pose pas d'altérations). null = accord libre.
 */
type Shape = number[] | null

const stack = (root: number, n: number) => Array.from({ length: n }, (_, i) => (root + 2 * i) % 7)
// accords parfaits majeurs et mineurs (pas l'accord diminué sur si)
const TRIADS: number[][] = [0, 1, 2, 3, 4, 5].map((r) => stack(r, 3))
const SEVENTHS: number[][] = [0, 1, 2, 3, 4, 5, 6].map((r) => stack(r, 4))
/** Part des accords de septième, dès 4 notes (en dessous, une septième incomplète sonnerait faux). */
const SEVENTH_SHARE = 0.35

function allShapes(coherent: boolean, size: number): Shape[] {
  if (!coherent) return [null]
  return size >= 4 ? [...TRIADS, ...SEVENTHS] : TRIADS
}

function orderedShapes(coherent: boolean, size: number, rng: Rng): Shape[] {
  if (!coherent) return [null]
  const triads = shuffle(rng, TRIADS)
  if (size < 4) return triads
  const sevenths = shuffle(rng, SEVENTHS)
  return rng() < SEVENTH_SHARE ? [...sevenths, ...triads] : [...triads, ...sevenths]
}

interface ChordPlan {
  slots: Slot[]
  size: number
  maxGap: number
  shape: Shape
  /** Zone « à cheval » : au moins une note sur chaque portée. */
  needBoth: boolean
}

/**
 * Recherche des accords possibles : `can(i, left, pm, cm)` dit si, la note courante étant en `i`,
 * on peut encore poser `left` notes au-dessus, chacune à au plus `maxGap` degrés de la précédente,
 * en finissant avec toutes les notes de l'accord (`pm`, si l'accord en a assez) et les deux portées (`cm`, si besoin).
 */
function chordSolver(plan: ChordPlan) {
  const { slots, size, maxGap, shape, needBoth } = plan
  const pcIndex = (i: number) => (shape ? shape.indexOf(slots[i].index % 7) : 0)
  const allowed = slots.map((_, i) => pcIndex(i) >= 0)
  const pcBit = (i: number) => (shape ? 1 << pcIndex(i) : 0)
  const clefBit = (i: number) => (slots[i].clef === 'treble' ? 1 : 2)
  const needPcs = shape && size >= shape.length ? (1 << shape.length) - 1 : 0
  const memo = new Map<number, boolean>()

  function next(i: number): number[] {
    const out: number[] = []
    for (let j = i + 1; j < slots.length && slots[j].index - slots[i].index <= maxGap; j++) if (allowed[j]) out.push(j)
    return out
  }

  function can(i: number, left: number, pm: number, cm: number): boolean {
    if (left === 0) return (pm & needPcs) === needPcs && (!needBoth || cm === 3)
    const key = ((i * 11 + left) * 16 + pm) * 4 + cm
    const hit = memo.get(key)
    if (hit !== undefined) return hit
    const ok = next(i).some((j) => can(j, left - 1, pm | pcBit(j), cm | clefBit(j)))
    memo.set(key, ok)
    return ok
  }

  const starts = () => slots.map((_, i) => i).filter((i) => allowed[i] && can(i, size - 1, pcBit(i), clefBit(i)))

  return { next, can, starts, pcBit, clefBit }
}

/** Un accord tiré au hasard parmi ceux que permet le plan, ou null s'il n'y en a aucun. */
function sampleChord(plan: ChordPlan, rng: Rng): Slot[] | null {
  const s = chordSolver(plan)
  const starts = s.starts()
  if (!starts.length) return null
  let i = pick(rng, starts)
  let pm = s.pcBit(i)
  let cm = s.clefBit(i)
  const out = [plan.slots[i]]
  for (let left = plan.size - 1; left > 0; left--) {
    const options = s.next(i).filter((j) => s.can(j, left - 1, pm | s.pcBit(j), cm | s.clefBit(j)))
    i = pick(rng, options)
    pm |= s.pcBit(i)
    cm |= s.clefBit(i)
    out.push(plan.slots[i])
  }
  return out
}

function planFor(settings: ReadingSettings, zone: Zone, size: number, shape: Shape): ChordPlan {
  return { slots: slotsFor(settings, zone), size, maxGap: settings.chords.maxGap, shape, needBoth: zone === 'both' }
}

/**
 * Un accord selon les réglages : taille tirée entre min et max, zone et accord au hasard.
 * Réglages trop serrés (tessiture, écart) : on essaie les autres zones et accords, puis moins de notes ;
 * null si même deux notes sont impossibles.
 */
export function generateChord(settings: ReadingSettings, rng: Rng = Math.random): ExerciseItem | null {
  const c = settings.chords
  const target = pickInt(rng, c.minNotes, c.maxNotes)
  const zones = orderedZones(settings.clefMode, rng)
  for (let size = target; size >= CHORD_SIZE_MIN; size--) {
    for (const zone of zones) {
      for (const shape of orderedShapes(c.coherent, size, rng)) {
        const chord = sampleChord(planFor(settings, zone, size, shape), rng)
        if (chord) return chord.map((slot) => ({ clef: slot.clef, pitch: fromDiatonicIndex(slot.index) }))
      }
    }
  }
  return null
}

/**
 * Plus grand nombre de notes possible par accord (plafonné au max réglé) vu la tessiture, l'écart et la cohérence ;
 * 0 si aucun accord n'est possible.
 */
export function maxChordSize(settings: ReadingSettings): number {
  const zones = zonesFor(settings.clefMode)
  for (let size = settings.chords.maxNotes; size >= CHORD_SIZE_MIN; size--) {
    const ok = zones.some((zone) =>
      allShapes(settings.chords.coherent, size).some((shape) => chordSolver(planFor(settings, zone, size, shape)).starts().length > 0),
    )
    if (ok) return size
  }
  return 0
}

/** Part des accords quand ils sont mêlés aux notes isolées. */
export const CHORD_SHARE = 1 / 3

/**
 * Génère `count` colonnes (notes isolées et/ou accords selon les réglages), en continuant depuis `previous`.
 * Les notes isolées suivent la marche aléatoire de `generateNotes` ; après un accord, elle repart de sa note la plus grave.
 */
export function generateItems(
  opts: { settings: ReadingSettings; count: number; previous?: ExerciseItem[] },
  rng: Rng = Math.random,
): ExerciseItem[] {
  const { settings } = opts
  const mode = settings.chords.mode
  const history: ExerciseNote[] = (opts.previous ?? []).map((item) => item[0])
  const out: ExerciseItem[] = []
  for (let i = 0; i < opts.count; i++) {
    const wantChord = mode === 'only' || (mode === 'mixed' && rng() < CHORD_SHARE)
    const item = (wantChord && generateChord(settings, rng)) || [nextNote(settings, history, rng)]
    history.push(item[0])
    out.push(item)
  }
  return out
}
