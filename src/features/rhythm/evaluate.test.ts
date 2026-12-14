import { describe, expect, it } from 'vitest'
import { parsePitch, type Step } from '@/music/model'
import { buildExercise, playedNotes, type RhythmExercise } from './generator'
import { evaluate, estimateMsPerBeat, type Press } from './evaluate'
import type { RhythmValue } from './settings'

/**
 * Appuis d'une exécution : attaque au début de chaque note, relâché `hold` de la valeur écrite plus tard.
 * `jitter[i]` décale l'attaque i (en temps), `steps` remplace les notes jouées.
 */
function perform(
  ex: RhythmExercise,
  msPerBeat: number,
  opts: { hold?: number; jitter?: number[]; holds?: Record<number, number>; steps?: Step[]; origin?: number } = {},
): Press[] {
  const origin = opts.origin ?? 1000
  return playedNotes(ex).map((n, i) => {
    const down = origin + (n.start + (opts.jitter?.[i] ?? 0)) * msPerBeat
    const hold = opts.holds?.[i] ?? n.beats * (opts.hold ?? 0.9)
    return { step: opts.steps?.[i] ?? n.pitch!.step, down, up: down + hold * msPerBeat }
  })
}

const ex = (values: RhythmValue[], beats = 4, measures = 1) => buildExercise(beats, measures, values)

describe('évaluation sans tempo imposé', () => {
  const rhythm = ex(['q', '8', '8', 'h', 'qd', '8', 'qr', 'q'], 4, 2)

  it.each([45, 60, 90, 140])('valide un rythme juste à %i à la noire', (bpm) => {
    const r = evaluate(rhythm, perform(rhythm, 60_000 / bpm), 'normal')
    expect(r.ok).toBe(true)
    expect(r.msPerBeat).toBeCloseTo(60_000 / bpm)
  })

  it('tolère de petites irrégularités', () => {
    const jitter = [0, 0.06, -0.04, 0.05, -0.08, 0.05, 0.04, -0.06]
    expect(evaluate(rhythm, perform(rhythm, 700, { jitter }), 'normal').ok).toBe(true)
  })

  it('distingue « noire pointée croche » de « noire noire »', () => {
    const e = ex(['qd', '8', 'h'])
    // joué noire, noire : la noire pointée est trop courte, la croche trop longue
    const r = evaluate(e, perform(e, 600, { jitter: [0, -0.5, 0] }), 'normal')
    expect(r.ok).toBe(false)
    expect(r.verdicts[0].faults).toContain('short')
    expect(r.verdicts[1].faults).toContain('long')
  })

  it('distingue une blanche de « noire + soupir » par la tenue', () => {
    const blanche = ex(['h', 'q', 'q'])
    // blanche relâchée après un temps : mêmes attaques, mais note pas tenue
    const r = evaluate(blanche, perform(blanche, 600, { holds: { 0: 0.95 } }), 'normal')
    expect(r.verdicts[0].faults).toEqual(['released'])

    const soupir = ex(['q', 'qr', 'q', 'q'])
    // bouton tenu pendant le soupir
    const r2 = evaluate(soupir, perform(soupir, 600, { holds: { 0: 1.95 } }), 'normal')
    expect(r2.verdicts[0].faults).toEqual(['held'])
    expect(evaluate(soupir, perform(soupir, 600), 'normal').ok).toBe(true)
  })

  it('accepte des croches piquées', () => {
    const e = ex(['8', '8', '8', '8', 'h'])
    expect(evaluate(e, perform(e, 600, { holds: { 0: 0.15, 1: 0.18, 2: 0.15, 3: 0.2 } }), 'normal').ok).toBe(true)
  })

  it('juge la tenue de la dernière note', () => {
    const e = ex(['q', 'q', 'h'])
    expect(evaluate(e, perform(e, 600, { holds: { 2: 0.6 } }), 'normal').verdicts[2].faults).toEqual(['short'])
    expect(evaluate(e, perform(e, 600, { holds: { 2: 5 } }), 'normal').verdicts[2].faults).toEqual(['long'])
    const withRest = ex(['q', 'h', 'qr'])
    expect(evaluate(withRest, perform(withRest, 600, { holds: { 1: 2.9 } }), 'normal').verdicts[1].faults).toEqual(['held'])
  })

  it('marque les notes oubliées', () => {
    const e = ex(['q', 'q', 'q', 'q'])
    const r = evaluate(e, perform(e, 600).slice(0, 3), 'normal')
    expect(r.ok).toBe(false)
    expect(r.verdicts.map((v) => v.ok)).toEqual([true, true, true, false])
    expect(r.verdicts[3].faults).toEqual(['missing'])
  })

  it('vérifie les notes seulement si demandé', () => {
    const e = buildExercise(4, 1, ['q', 'q', 'h'], { pitches: ['C4', 'D4', 'E4'].map(parsePitch) })
    const presses = perform(e, 600, { steps: ['C', 'F', 'E'] })
    expect(evaluate(e, presses, 'normal').ok).toBe(true)
    const r = evaluate(e, presses, 'normal', { checkPitch: true })
    expect(r.verdicts.map((v) => v.faults)).toEqual([[], ['pitch'], []])
  })

  it("module l'exigence", () => {
    const e = ex(['q', 'q', 'q', 'q'])
    const presses = perform(e, 600, { jitter: [0, 0.25, 0, 0] }) // 2e noire 25 % trop tard
    expect(evaluate(e, presses, 'easy').ok).toBe(true)
    expect(evaluate(e, presses, 'strict').ok).toBe(false)
  })

  it('valide toujours une ronde seule (tempo donné par sa tenue)', () => {
    const e = ex(['w'])
    expect(evaluate(e, perform(e, 300), 'strict').ok).toBe(true)
    expect(estimateMsPerBeat(e, perform(e, 500, { hold: 1 }))).toBeCloseTo(500)
  })
})
