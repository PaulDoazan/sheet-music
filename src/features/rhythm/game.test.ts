import { describe, expect, it } from 'vitest'
import { seededRng } from '../reading/generator'
import { createRhythmGame, DEFAULT_BPM } from './game'
import { playedNotes } from './generator'
import { DEFAULT_RHYTHM_SETTINGS } from './settings'

function setupGame() {
  const game = createRhythmGame()
  game.setup({ ...DEFAULT_RHYTHM_SETTINGS, measures: 1 }, seededRng(7))
  return game
}

/** Joue l'exercice en cours, juste, à `k` ms par temps ; `upTo` notes seulement. */
function playAll(game: ReturnType<typeof createRhythmGame>, k = 500, upTo?: number) {
  const notes = playedNotes(game.state.exercise!).slice(0, upTo)
  for (const n of notes) {
    game.press('C', n.start * k)
    game.release('C', (n.start + n.beats * 0.9) * k)
  }
  return notes
}

describe('partie de lecture rythmique', () => {
  it("attend le premier appui, puis enregistre jusqu'à la dernière note relâchée", () => {
    const game = setupGame()
    expect(game.state.phase).toBe('ready')
    expect(game.state.exercise).not.toBeNull()
    const notes = playedNotes(game.state.exercise!)
    game.press('C', 0)
    expect(game.state.phase).toBe('recording')
    game.release('C', 100)
    playAll(game, 500) // rejoue depuis le début : seules les appuis manquants comptent
    expect(game.state.presses).toHaveLength(notes.length)
    expect(game.state.phase).toBe('review')
  })

  it('compte un exercice juste et donne le tempo de relecture', () => {
    const game = setupGame()
    playAll(game, 500)
    expect(game.state.evaluation?.ok).toBe(true)
    expect(game.state).toMatchObject({ done: 1, correct: 1, streak: 1 })
    expect(game.playbackBpm()).toBe(120)
  })

  it("ignore les appuis pendant la relecture, puis repart sur de nouvelles mesures", () => {
    const game = setupGame()
    playAll(game)
    const before = game.state.exercise
    expect(game.press('C', 99_999)).toBeNull()
    game.next()
    expect(game.state.phase).toBe('ready')
    expect(game.state.exercise).not.toBe(before)
    expect(game.state.exerciseNo).toBe(2)
  })

  it("clôt un essai incomplet après un silence trop long", () => {
    const game = createRhythmGame()
    game.setup({ ...DEFAULT_RHYTHM_SETTINGS, measures: 1, values: ['q'] }, seededRng(1))
    playAll(game, 500, 2) // 2 noires sur 4
    const deadline = game.idleDeadline()!
    expect(deadline).toBeGreaterThan(1000)
    game.tick(deadline - 1)
    expect(game.state.phase).toBe('recording')
    game.tick(deadline)
    expect(game.state.phase).toBe('review')
    expect(game.state.evaluation?.ok).toBe(false)
    expect(game.state.streak).toBe(0)
  })

  it("n'a pas d'échéance tant qu'une note est tenue", () => {
    const game = setupGame()
    game.press('C', 0)
    expect(game.idleDeadline()).toBeNull()
  })

  it('ne relâche que la note tenue correspondante', () => {
    const game = createRhythmGame()
    game.setup({ ...DEFAULT_RHYTHM_SETTINGS, pitches: 'treble' }, seededRng(2))
    game.press('D', 0)
    game.release('E', 100)
    expect(game.state.presses[0].up).toBeNull()
    game.release('D', 200)
    expect(game.state.presses[0].up).toBe(200)
  })

  it('relit au tempo par défaut sans estimation', () => {
    expect(createRhythmGame().playbackBpm()).toBe(DEFAULT_BPM)
  })
})
