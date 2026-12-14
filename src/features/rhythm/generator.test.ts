import { describe, expect, it } from 'vitest'
import { diatonicIndex, parsePitch } from '@/music/model'
import { seededRng } from '../reading/generator'
import { canGenerate, DO_PITCH, exerciseBeats, fitsAt, generateExercise, playedNotes } from './generator'
import { DEFAULT_RHYTHM_SETTINGS, NOTE_VALUES, REST_VALUES, type RhythmSettings, type RhythmValue } from './settings'

const ALL: RhythmValue[] = [...NOTE_VALUES, ...REST_VALUES].map((v) => v.value)

describe('placement des valeurs', () => {
  it('garde une valeur brève dans son temps, calée sur sa durée', () => {
    expect(fitsAt('8', 2, 4)).toBe(true) // 2e croche du temps
    expect(fitsAt('8', 1, 4)).toBe(false) // à cheval sur la 1re croche
    expect(fitsAt('16', 3, 4)).toBe(true)
    expect(fitsAt('8r', 6, 4)).toBe(true)
  })

  it('commence les autres valeurs sur un temps', () => {
    expect(fitsAt('q', 2, 4)).toBe(false)
    expect(fitsAt('qd', 4, 4)).toBe(true)
    expect(fitsAt('qd', 12, 4)).toBe(false) // dépasse la mesure
  })

  it('ne fait pas chevaucher la blanche le milieu d’une mesure à 4 temps', () => {
    expect(fitsAt('h', 4, 4)).toBe(false)
    expect(fitsAt('h', 8, 4)).toBe(true)
    expect(fitsAt('h', 4, 3)).toBe(true)
  })

  it('réserve ronde et pause à une mesure à 4 temps entière', () => {
    expect(fitsAt('w', 0, 4)).toBe(true)
    expect(fitsAt('w', 0, 3)).toBe(false)
    expect(fitsAt('wr', 4, 4)).toBe(false)
  })
})

describe('génération', () => {
  const cases: RhythmSettings[] = [
    DEFAULT_RHYTHM_SETTINGS,
    { ...DEFAULT_RHYTHM_SETTINGS, measures: 4, beats: 3, values: ['hd', 'h', 'q', '8', 'hr', 'qr'] },
    { ...DEFAULT_RHYTHM_SETTINGS, measures: 3, beats: 2, values: ['qd', '8', '16', '8r'] },
    { ...DEFAULT_RHYTHM_SETTINGS, measures: 4, beats: 4, values: ALL },
  ]

  it.each(cases)('remplit chaque mesure exactement, sans silence en tête ni silences enchaînés (%#)', (s) => {
    for (let seed = 1; seed <= 60; seed++) {
      const ex = generateExercise(s, seededRng(seed))!
      expect(ex).not.toBeNull()
      expect(ex.events.reduce((t, e) => t + e.beats, 0)).toBeCloseTo(exerciseBeats(ex))
      for (const e of ex.events) {
        expect(s.values).toContain(e.value)
        // aucune valeur ne franchit une barre de mesure
        expect(Math.floor((e.start + e.beats - 1e-6) / s.beats)).toBe(e.measure)
      }
      expect(ex.events[0].rest).toBe(false)
      ex.events.forEach((e, i) => i && expect(e.rest && ex.events[i - 1].rest).toBe(false))
    }
  })

  it('écrit toutes les notes sur Do en mode « Do seul »', () => {
    const ex = generateExercise(DEFAULT_RHYTHM_SETTINGS, seededRng(3))!
    expect(playedNotes(ex).every((n) => n.pitch === DO_PITCH)).toBe(true)
    expect(ex.clef).toBe('treble')
  })

  it('tire des notes conjointes dans la tessiture en mode avec notes', () => {
    const ex = generateExercise({ ...DEFAULT_RHYTHM_SETTINGS, measures: 4, pitches: 'bass' }, seededRng(5))!
    expect(ex.clef).toBe('bass')
    const idx = playedNotes(ex).map((n) => diatonicIndex(n.pitch!))
    const [lo, hi] = [diatonicIndex(parsePitch('G2')), diatonicIndex(parsePitch('A3'))]
    idx.forEach((d, i) => {
      expect(d).toBeGreaterThanOrEqual(lo)
      expect(d).toBeLessThanOrEqual(hi)
      if (i) expect(Math.abs(d - idx[i - 1])).toBeLessThanOrEqual(2)
    })
  })

  it('refuse des valeurs qui ne remplissent pas la mesure', () => {
    expect(canGenerate({ values: ['w'], beats: 3, measures: 1 })).toBe(false)
    expect(canGenerate({ values: ['qr', 'hr'], beats: 4, measures: 1 })).toBe(false)
    expect(canGenerate({ values: ['qd'], beats: 4, measures: 2 })).toBe(false)
    expect(canGenerate({ values: ['qd', '8'], beats: 4, measures: 2 })).toBe(true)
    expect(generateExercise({ ...DEFAULT_RHYTHM_SETTINGS, values: ['w'], beats: 3 })).toBeNull()
  })
})
