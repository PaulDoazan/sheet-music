import { beforeEach, describe, expect, it } from 'vitest'
import { LOOKAHEAD, createReadingGame } from './game'
import { seededRng } from './generator'
import { STEPS, type Step } from '@/music/model'
import { DEFAULT_CHORDS, DEFAULT_SETTINGS, type ClefMode, type ReadingSettings } from './settings'

function settingsFor(clefMode: ClefMode, maxLeap = 2): ReadingSettings {
  return { ...DEFAULT_SETTINGS, clefMode, maxLeap }
}

function wrongStep(s: Step): Step {
  return STEPS[(STEPS.indexOf(s) + 1) % 7]
}

describe('createReadingGame', () => {
  beforeEach(() => localStorage.clear())

  it('compte juste / faux, plancher à 0, avance le curseur', () => {
    const g = createReadingGame()
    g.setup(settingsFor('treble'), seededRng(1))
    expect(g.answer('C')).toBeNull() // pas encore démarré
    g.start(0)
    const r1 = g.answer(wrongStep(g.currentNote.value!.pitch.step))!
    expect(r1.ok).toBe(false)
    expect(g.state.score).toBe(0)
    expect(g.state.wrong).toBe(1)
    expect(g.state.items[0].notes[0].status).toBe('wrong')
    expect(g.state.cursor).toBe(1)
    g.answer(g.currentNote.value!.pitch.step)
    g.answer(g.currentNote.value!.pitch.step)
    expect(g.state.score).toBe(2)
    g.answer(wrongStep(g.currentNote.value!.pitch.step))
    expect(g.state.score).toBe(1)
    expect(g.accuracy.value).toBe(50)
  })

  it('garde toujours des notes d\'avance sur le ruban', () => {
    const g = createReadingGame()
    g.setup(settingsFor('both', 5), seededRng(2))
    g.start(0)
    expect(g.state.items).toHaveLength(LOOKAHEAD)
    const firstIds = g.state.items.map((n) => n.id)
    for (let i = 0; i < 50; i++) g.answer(g.currentNote.value!.pitch.step)
    expect(g.state.cursor).toBe(50)
    expect(g.state.items.length - g.state.cursor).toBe(LOOKAHEAD)
    expect(g.state.items.slice(0, LOOKAHEAD).map((n) => n.id)).toEqual(firstIds)
    expect(g.state.items.slice(0, 50).every((i) => i.notes.every((n) => n.status === 'correct'))).toBe(true)
    expect(new Set(g.state.items.map((n) => n.id)).size).toBe(g.state.items.length)
  })

  it('sans limite : ne finit pas seul, Terminer calcule le temps joué, pas de record', () => {
    const g = createReadingGame()
    g.setup({ ...settingsFor('treble'), duration: Infinity }, seededRng(5))
    g.start(1000)
    g.answer(g.currentNote.value!.pitch.step)
    g.tick(1000 + 3_600_000)
    expect(g.state.phase).toBe('playing')
    expect(g.state.elapsedMs).toBe(3_600_000)
    g.finish(1000 + 90_000)
    expect(g.state.phase).toBe('finished')
    expect(g.state.elapsedMs).toBe(90_000)
    expect(g.state.newRecord).toBe(false)
    expect(localStorage.getItem('sheet-music:records-v2')).toBeNull()
  })

  it('dure 1 min par défaut', () => {
    const g = createReadingGame()
    g.setup(settingsFor('treble'), seededRng(1))
    expect(g.durationMs.value).toBe(60_000)
    expect(g.state.remainingMs).toBe(60_000)
    g.start(0)
    g.tick(59_999)
    expect(g.state.phase).toBe('playing')
    g.tick(60_000)
    expect(g.state.phase).toBe('finished')
  })

  it('termine à la durée réglée et enregistre le record', () => {
    const g = createReadingGame()
    g.setup({ ...settingsFor('bass', 4), duration: 180 }, seededRng(3))
    g.start(1000)
    g.answer(g.currentNote.value!.pitch.step)
    g.tick(1000 + 180_000 - 1)
    expect(g.state.phase).toBe('playing')
    g.tick(1000 + 180_000)
    expect(g.state.phase).toBe('finished')
    expect(g.state.newRecord).toBe(true)
    expect(g.answer('C')).toBeNull()

    g.setup({ ...settingsFor('bass', 4), duration: 180 }, seededRng(4))
    expect(g.state.bestBefore).toBe(1)
    // record propre à la durée
    g.setup({ ...settingsFor('bass', 4), duration: 60 }, seededRng(4))
    expect(g.state.bestBefore).toBe(0)
  })

  it('accord : de la plus grave à la plus aiguë, une note ratée passe à celle du dessus', () => {
    const g = createReadingGame()
    const chords = { ...DEFAULT_CHORDS, mode: 'only' as const, minNotes: 3, maxNotes: 3, maxGap: 4 }
    g.setup({ ...settingsFor('treble'), ranges: { ...DEFAULT_SETTINGS.ranges, treble: { low: 'C4', high: 'A5' } }, chords }, seededRng(6))
    g.start(0)
    const chord = g.state.items[0]
    expect(chord.notes).toHaveLength(3)
    // grave → aiguë
    expect(chord.notes.map((n) => n.pitch.octave * 7 + STEPS.indexOf(n.pitch.step))).toEqual(
      [...chord.notes.map((n) => n.pitch.octave * 7 + STEPS.indexOf(n.pitch.step))].sort((a, b) => a - b),
    )
    expect(g.currentNote.value!.id).toBe(chord.notes[0].id)

    const r1 = g.answer(chord.notes[0].pitch.step)!
    expect(r1).toMatchObject({ ok: true, done: false, index: 0 })
    expect(g.state.sub).toBe(1)
    const r2 = g.answer(wrongStep(chord.notes[1].pitch.step))!
    expect(r2).toMatchObject({ ok: false, done: false })
    expect(g.currentNote.value!.id).toBe(chord.notes[2].id)
    const r3 = g.answer(chord.notes[2].pitch.step)!
    expect(r3).toMatchObject({ ok: true, done: true, index: 0 })
    expect(r3.item.id).toBe(chord.id)
    expect(chord.notes.map((n) => n.status)).toEqual(['correct', 'wrong', 'correct'])
    expect(g.state.cursor).toBe(1)
    expect(g.state.sub).toBe(0)
    expect(g.state.score).toBe(1)
    expect([g.state.correct, g.state.wrong]).toEqual([2, 1])
    expect(g.state.items.length - g.state.cursor).toBe(LOOKAHEAD)
  })

  it('records propres aux réglages d\'accords', () => {
    const g = createReadingGame()
    const chords = { ...DEFAULT_CHORDS, mode: 'mixed' as const }
    g.setup({ ...settingsFor('treble'), chords }, seededRng(3))
    g.start(0)
    g.answer(g.currentNote.value!.pitch.step)
    g.finish(1000)
    expect(g.state.newRecord).toBe(true)
    g.setup({ ...settingsFor('treble'), chords }, seededRng(3))
    expect(g.state.bestBefore).toBe(1)
    g.setup(settingsFor('treble'), seededRng(3))
    expect(g.state.bestBefore).toBe(0)
  })
})
