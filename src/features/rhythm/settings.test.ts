import { describe, expect, it } from 'vitest'
import {
  DEFAULT_RHYTHM_SETTINGS,
  normalizeValues,
  parseRhythmSettings,
  rhythmFromQuery,
  rhythmSummary,
  rhythmToQuery,
  type RhythmSettings,
} from './settings'

describe('réglages du rythme', () => {
  it('relit tolérant : champ absent ou invalide → défaut', () => {
    expect(parseRhythmSettings(null)).toEqual(DEFAULT_RHYTHM_SETTINGS)
    const s = parseRhythmSettings({ measures: 9, beats: 3, values: ['q', 'zz', 'w', 'q'], pitches: 'bass', tolerance: 'x' })
    expect(s).toEqual({ ...DEFAULT_RHYTHM_SETTINGS, beats: 3, values: ['w', 'q'], pitches: 'bass' })
  })

  it('garde les valeurs par défaut si la liste relue est vide', () => {
    expect(parseRhythmSettings({ values: [] }).values).toEqual(DEFAULT_RHYTHM_SETTINGS.values)
  })

  it("range les valeurs dans l'ordre canonique, sans doublon", () => {
    expect(normalizeValues(['qr', '8', 'w', '8', 'hd'])).toEqual(['w', 'hd', '8', 'qr'])
  })

  it("fait l'aller-retour par l'URL", () => {
    const s: RhythmSettings = { measures: 4, beats: 3, values: ['hd', 'q', '8r'], pitches: 'treble', tolerance: 'strict' }
    expect(rhythmFromQuery(rhythmToQuery(s), DEFAULT_RHYTHM_SETTINGS)).toEqual(s)
  })

  it('remplace un paramètre invalide par le repli', () => {
    const s = rhythmFromQuery({ m: '7', ts: '5', v: 'nope', p: 'alto', tol: 'mou' }, DEFAULT_RHYTHM_SETTINGS)
    expect(s).toEqual(DEFAULT_RHYTHM_SETTINGS)
  })

  it('résume les réglages', () => {
    expect(rhythmSummary(DEFAULT_RHYTHM_SETTINGS)).toBe('2 mesures à 4 temps · Do seul')
    expect(rhythmSummary({ ...DEFAULT_RHYTHM_SETTINGS, measures: 1, pitches: 'bass' })).toBe('1 mesure à 4 temps · Clé de Fa')
  })
})
