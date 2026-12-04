import { describe, expect, it } from 'vitest'
import { chordGroups, LINE_MEASURES, measureFill, migrateScore, normalizeChords, timeline } from './measures'
import type { Note, Score } from './types'

let k = 0
const q = (over: Partial<Note> = {}): Note => ({ id: `n${k++}`, pitch: { step: 'C', octave: 5 }, duration: 'q', ...over })
const base = (): Score => ({
  id: 's',
  bpm: 80,
  timeSignature: [4, 4],
  staves: [{ id: 'a', clef: 'treble', voices: [{ id: 'v', notes: [] }] }],
})

describe('measures', () => {
  it('measureFill : 5 états', () => {
    expect(measureFill([], 4).state).toBe('empty')
    expect(measureFill([q({ point: true }), q({ duration: 'w' })], 4).state).toBe('points')
    expect(measureFill([q(), q(), q(), q()], 4)).toEqual({ used: 4, state: 'full' })
    expect(measureFill([q({ duration: 'h' })], 4)).toEqual({ used: 2, state: 'under' })
    expect(measureFill([q({ duration: 'w' }), q()], 4)).toEqual({ used: 5, state: 'over' })
  })

  it('migre une partition v1 en mesures (multiple de 4), de façon idempotente', () => {
    const s = base()
    s.staves[0].voices[0].notes = Array.from({ length: 6 }, () => q())
    const m = migrateScore(s)
    expect(LINE_MEASURES).toBe(4)
    expect(m.measureCount).toBe(4)
    expect(m.staves[0].voices[0].measures!.map((x) => x.length)).toEqual([4, 2, 0, 0])
    expect(m.staves[0].voices[0].notes).toEqual([])
    expect(migrateScore(m)).toEqual(m)
  })

  it('aligne toutes les voix sur le même nombre de mesures', () => {
    const s = base()
    s.staves.push({ id: 'b', clef: 'bass', voices: [{ id: 'v', notes: [], measures: [[], [], [], [], [q()]] }] })
    const m = migrateScore(s)
    expect(m.measureCount).toBe(8)
    expect(m.staves.map((st) => st.voices[0].measures!.length)).toEqual([8, 8])
  })

  it('timeline : chaque mesure démarre à index × longueur, même si la précédente déborde', () => {
    const over = [q(), q(), q(), q(), q()]
    const second = q()
    const s = { ...base(), measureCount: 4 }
    s.staves[0].voices[0].measures = [over, [second], [], []]
    const t = timeline(s)
    expect(t.find((e) => e.note === over[4])!.start).toBe(4)
    expect(t.find((e) => e.note === second)!.start).toBe(4)
  })
})

describe('accords', () => {
  it('une note d’accord ne fait pas avancer le temps', () => {
    expect(measureFill([q({ duration: 'h' }), q({ duration: 'h', chord: true }), q({ duration: 'h' })], 4).state).toBe('full')
    const s = base()
    const a = q({ duration: 'h' })
    const b = q({ duration: 'h', chord: true })
    const c = q()
    s.staves[0].voices[0].measures = [[a, b, c]]
    expect(timeline(s).map((e) => [e.note.id, e.start])).toEqual([
      [a.id, 0],
      [b.id, 0],
      [c.id, 2],
    ])
  })
  it('chordGroups', () => {
    expect(chordGroups([q(), q({ chord: true }), q({ chord: true }), q()])).toEqual([
      [0, 3],
      [3, 4],
    ])
  })
  it('normalizeChords : drapeaux impossibles retirés, durée alignée sur la tête', () => {
    const m = [
      q({ chord: true }),
      q({ duration: 'h', dots: 1 }),
      q({ duration: '8', chord: true }),
      q({ pitch: null }),
      q({ chord: true }),
    ]
    normalizeChords(m)
    expect(m.map((n) => [n.chord ?? false, n.duration, n.dots ?? 0])).toEqual([
      [false, 'q', 0],
      [false, 'h', 1],
      [true, 'h', 1],
      [false, 'q', 0],
      [false, 'q', 0],
    ])
  })
})
