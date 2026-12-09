import { describe, expect, it } from 'vitest'
import { diatonicIndex, parsePitch, samePitch } from '@/music/model'
import { generateChord, generateItems, generateNotes, maxChordSize, seededRng, type ExerciseItem } from './generator'
import { DEFAULT_CHORDS, DEFAULT_SETTINGS, type ChordSettings, type ClefMode, type ReadingSettings } from './settings'

const MODES: ClefMode[] = ['treble', 'bass', 'both']

function make(clefMode: ClefMode, t: [string, string], b: [string, string], maxLeap: number): ReadingSettings {
  return {
    clefMode,
    ranges: { treble: { low: t[0], high: t[1] }, bass: { low: b[0], high: b[1] } },
    maxLeap,
    duration: 60,
    chords: { ...DEFAULT_CHORDS },
  }
}

// Cinq réglages équivalents aux anciens niveaux (bornes ramenées dans ALLOWED).
const TABLE: { name: string; t: [string, string]; b: [string, string]; leap: number }[] = [
  { name: 'portée, petits sauts', t: ['E4', 'F5'], b: ['G2', 'A3'], leap: 2 },
  { name: '1 ligne supplémentaire', t: ['C4', 'A5'], b: ['E2', 'C4'], leap: 4 },
  { name: '2 lignes supplémentaires', t: ['A3', 'C6'], b: ['C2', 'E4'], leap: 5 },
  { name: '3 lignes, octave', t: ['F3', 'E6'], b: ['A1', 'G4'], leap: 7 },
  { name: 'tout le clavier, libre', t: ['D3', 'G6'], b: ['F1', 'B4'], leap: Infinity },
]

describe('generateNotes', () => {
  TABLE.forEach((row, li) => {
    for (const clefMode of MODES) {
      it(`respecte tessiture et sauts — ${row.name}, ${clefMode}`, () => {
        const settings = make(clefMode, row.t, row.b, row.leap)
        const notes = generateNotes({ settings, count: 400 }, seededRng((li + 1) * 31 + clefMode.length))
        expect(notes).toHaveLength(400)
        let run = 0
        notes.forEach((n, i) => {
          if (clefMode !== 'both') expect(n.clef).toBe(clefMode)
          const r = settings.ranges[n.clef]
          const idx = diatonicIndex(n.pitch)
          expect(idx).toBeGreaterThanOrEqual(diatonicIndex(parsePitch(r.low)))
          expect(idx).toBeLessThanOrEqual(diatonicIndex(parsePitch(r.high)))
          const prev = notes[i - 1]
          if (prev && prev.clef === n.clef) {
            expect(samePitch(prev.pitch, n.pitch)).toBe(false)
            expect(Math.abs(idx - diatonicIndex(prev.pitch))).toBeLessThanOrEqual(row.leap)
          }
          run = prev && prev.clef === n.clef ? run + 1 : 1
          if (clefMode === 'both') expect(run).toBeLessThanOrEqual(3)
        })
        if (clefMode === 'both') {
          expect(notes.some((n) => n.clef === 'treble')).toBe(true)
          expect(notes.some((n) => n.clef === 'bass')).toBe(true)
        }
      })
    }
  })

  it('continue la marche depuis la page précédente', () => {
    const rng = seededRng(7)
    const settings = { ...DEFAULT_SETTINGS, maxLeap: 2 }
    const first = generateNotes({ settings, count: 8 }, rng)
    const next = generateNotes({ settings, count: 1, previous: first }, rng)
    const gap = Math.abs(diatonicIndex(next[0].pitch) - diatonicIndex(first[7].pitch))
    expect(gap).toBeGreaterThan(0)
    expect(gap).toBeLessThanOrEqual(2)
  })

  it('tessiture de deux notes, saut 2de : alterne sans répétition', () => {
    const settings = make('treble', ['E4', 'F4'], ['G2', 'A3'], 1)
    const notes = generateNotes({ settings, count: 50 }, seededRng(5))
    notes.forEach((n, i) => {
      expect(['E4', 'F4']).toContain(`${n.pitch.step}${n.pitch.octave}`)
      if (i) expect(samePitch(notes[i - 1].pitch, n.pitch)).toBe(false)
    })
  })

  it('saut libre sur D3–G6 : produit au moins un saut > 7 degrés', () => {
    const settings = make('treble', ['D3', 'G6'], ['G2', 'A3'], Infinity)
    const notes = generateNotes({ settings, count: 400 }, seededRng(11))
    const big = notes.some((n, i) => i > 0 && Math.abs(diatonicIndex(n.pitch) - diatonicIndex(notes[i - 1].pitch)) > 7)
    expect(big).toBe(true)
  })

  it('saut 7 sur tessiture E4–G4 : reste dans la tessiture', () => {
    const settings = make('treble', ['E4', 'G4'], ['G2', 'A3'], 7)
    const notes = generateNotes({ settings, count: 200 }, seededRng(3))
    for (const n of notes) expect(['E4', 'F4', 'G4']).toContain(`${n.pitch.step}${n.pitch.octave}`)
  })
})

// ---------- accords ----------

const idx = (n: { pitch: Parameters<typeof diatonicIndex>[0] }) => diatonicIndex(n.pitch)
const pitches = (item: ExerciseItem) => item.map((n) => `${n.pitch.step}${n.pitch.octave}`).join(' ')

function withChords(base: ReadingSettings, chords: Partial<ChordSettings>): ReadingSettings {
  return { ...base, chords: { ...DEFAULT_CHORDS, mode: 'only', ...chords } }
}

/** Notes de la plus grave à la plus aiguë, distinctes, dans la tessiture de leur portée, écart respecté. */
function checkChord(settings: ReadingSettings, item: ExerciseItem) {
  item.forEach((n, i) => {
    const r = settings.ranges[n.clef]
    expect(idx(n)).toBeGreaterThanOrEqual(diatonicIndex(parsePitch(r.low)))
    expect(idx(n)).toBeLessThanOrEqual(diatonicIndex(parsePitch(r.high)))
    if (i) {
      expect(idx(n)).toBeGreaterThan(idx(item[i - 1]))
      expect(idx(n) - idx(item[i - 1])).toBeLessThanOrEqual(settings.chords.maxGap)
    }
  })
}

/** Classes de hauteur d'un accord parfait ou de septième sur un degré de do majeur ? */
function isTertian(item: ExerciseItem): boolean {
  const pcs = new Set(item.map((n) => idx(n) % 7))
  return [0, 1, 2, 3, 4, 5, 6].some((root) => {
    const chord = [0, 2, 4, 6].map((k) => (root + k) % 7)
    return [...pcs].every((pc) => chord.includes(pc))
  })
}

describe('generateChord', () => {
  const wide = make('both', ['C4', 'C6'], ['C2', 'B3'], 2)

  it('accords cohérents : notes d\'un même accord, toutes présentes dès qu\'il y en a assez', () => {
    const settings = withChords(wide, { minNotes: 3, maxNotes: 3, maxGap: 4, coherent: true })
    const rng = seededRng(21)
    for (let k = 0; k < 300; k++) {
      const chord = generateChord(settings, rng)!
      expect(chord).toHaveLength(3)
      checkChord(settings, chord)
      expect(isTertian(chord), pitches(chord)).toBe(true)
      // triade complète : 3 notes, 3 classes de hauteur
      expect(new Set(chord.map((n) => idx(n) % 7)).size).toBe(3)
    }
  })

  it('accords libres : produit aussi des secondes (dissonances)', () => {
    const settings = withChords(wide, { minNotes: 3, maxNotes: 3, maxGap: 2, coherent: false })
    const rng = seededRng(4)
    const chords = Array.from({ length: 200 }, () => generateChord(settings, rng)!)
    chords.forEach((c) => checkChord(settings, c))
    expect(chords.some((c) => c.some((n, i) => i > 0 && idx(n) - idx(c[i - 1]) === 1))).toBe(true)
  })

  it('nombre de notes entre min et max, jusqu\'à 10 sur les deux portées', () => {
    const settings = withChords(make('both', ['C4', 'G6'], ['F1', 'B3'], 2), { minNotes: 8, maxNotes: 10, maxGap: 4 })
    const rng = seededRng(9)
    const sizes = new Set<number>()
    for (let k = 0; k < 120; k++) {
      const chord = generateChord(settings, rng)!
      checkChord(settings, chord)
      expect(isTertian(chord), pitches(chord)).toBe(true)
      sizes.add(chord.length)
    }
    expect([...sizes].sort()).toEqual([10, 8, 9])
  })

  it('Sol + Fa : des accords sur chaque portée et à cheval sur les deux', () => {
    const settings = withChords(wide, { minNotes: 3, maxNotes: 4, maxGap: 5 })
    const rng = seededRng(13)
    const kinds = new Set<string>()
    for (let k = 0; k < 200; k++) {
      const chord = generateChord(settings, rng)!
      checkChord(settings, chord)
      kinds.add([...new Set(chord.map((n) => n.clef))].join('+'))
      // à cheval : la Fa en dessous, la Sol au-dessus
      const firstTreble = chord.findIndex((n) => n.clef === 'treble')
      if (firstTreble > 0) expect(chord.slice(firstTreble).every((n) => n.clef === 'treble')).toBe(true)
    }
    expect(kinds).toEqual(new Set(['treble', 'bass', 'bass+treble']))
  })

  it('une seule clé : accords sur cette portée seulement', () => {
    const settings = withChords(make('bass', ['C4', 'C6'], ['C2', 'B3'], 2), { minNotes: 2, maxNotes: 4, maxGap: 7 })
    const rng = seededRng(2)
    for (let k = 0; k < 100; k++) expect(generateChord(settings, rng)!.every((n) => n.clef === 'bass')).toBe(true)
  })

  it('réglages trop serrés : moins de notes, ou null si même deux sont impossibles', () => {
    // E4–G4 : 3 positions ; 5 notes impossibles → au plus 3
    const narrow = withChords(make('treble', ['E4', 'G4'], ['G2', 'A3'], 2), { minNotes: 5, maxNotes: 5, maxGap: 1, coherent: false })
    expect(generateChord(narrow, seededRng(1))).toHaveLength(3)
    // accords cohérents à la seconde : aucune triade (sur E4–G4, pas de septième possible)
    const none = withChords(make('treble', ['E4', 'G4'], ['G2', 'A3'], 2), { minNotes: 2, maxNotes: 3, maxGap: 1, coherent: true })
    expect(generateChord(none, seededRng(1))).toBeNull()
  })
})

describe('maxChordSize', () => {
  it('plafonné au max réglé, réduit par la tessiture et l\'écart', () => {
    const wide = make('both', ['C4', 'G6'], ['F1', 'B3'], 2)
    expect(maxChordSize(withChords(wide, { maxNotes: 10, maxGap: 4 }))).toBe(10)
    // Mi4–Fa5 en Sol, écart ≤ quarte : Fa La Do Mi (septième) donne Mi4 Fa4 La4 Do5 Mi5 Fa5, 6 notes au plus
    expect(maxChordSize(withChords(DEFAULT_SETTINGS, { maxNotes: 10, maxGap: 3 }))).toBe(6)
    // 3 notes au plus réglées : accords parfaits seulement, toujours possibles
    expect(maxChordSize(withChords(DEFAULT_SETTINGS, { maxNotes: 3, maxGap: 3 }))).toBe(3)
    expect(maxChordSize(withChords(DEFAULT_SETTINGS, { maxNotes: 10, maxGap: 7, coherent: false }))).toBe(9) // les 9 positions de Mi4 à Fa5
    expect(maxChordSize(withChords(DEFAULT_SETTINGS, { minNotes: 2, maxNotes: 3, maxGap: 1, coherent: true }))).toBe(0)
  })
})

describe('generateItems', () => {
  it('sans accords : uniquement des notes isolées, comme generateNotes', () => {
    const settings = make('both', ['E4', 'F5'], ['G2', 'A3'], 2)
    const items = generateItems({ settings, count: 100 }, seededRng(3))
    expect(items.every((i) => i.length === 1)).toBe(true)
    expect(items.map((i) => i[0])).toEqual(generateNotes({ settings, count: 100 }, seededRng(3)))
  })

  it('accords seuls : que des accords', () => {
    const settings = withChords(make('treble', ['C4', 'A5'], ['G2', 'A3'], 2), { minNotes: 2, maxNotes: 4, maxGap: 4 })
    const items = generateItems({ settings, count: 60 }, seededRng(8))
    items.forEach((i) => {
      expect(i.length).toBeGreaterThanOrEqual(2)
      expect(i.length).toBeLessThanOrEqual(4)
      checkChord(settings, i)
    })
  })

  it('accords + notes : environ un tiers d\'accords, les notes isolées gardent le saut max', () => {
    const settings = withChords(make('treble', ['C4', 'A5'], ['G2', 'A3'], 2), { mode: 'mixed', minNotes: 3, maxNotes: 3, maxGap: 4 })
    const items = generateItems({ settings, count: 600 }, seededRng(17))
    const chords = items.filter((i) => i.length > 1).length
    expect(chords / items.length).toBeGreaterThan(0.25)
    expect(chords / items.length).toBeLessThan(0.42)
    items.forEach((item, k) => {
      const prev = items[k - 1]
      if (item.length === 1 && prev) expect(Math.abs(idx(item[0]) - idx(prev[0]))).toBeLessThanOrEqual(2)
    })
  })

  it('réglages sans accord possible : notes isolées à la place', () => {
    const settings = withChords(make('treble', ['E4', 'G4'], ['G2', 'A3'], 2), { minNotes: 2, maxNotes: 3, maxGap: 1, coherent: true })
    const items = generateItems({ settings, count: 20 }, seededRng(5))
    expect(items.every((i) => i.length === 1)).toBe(true)
  })
})
