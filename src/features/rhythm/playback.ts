/**
 * Relecture d'un rythme : une mesure de décompte au métronome, puis les notes au piano avec le métronome sur chaque temps.
 * Les sons sont programmés au fil de l'eau, peu avant leur instant (horloge audio), pour pouvoir s'arrêter net.
 */
import { pianoForScheduling } from '@/music/audio/piano'
import { soundOn } from '@/music/audio/soundPref'
import { exerciseBeats, type RhythmExercise } from './generator'

export interface PlaybackCallbacks {
  /** Début d'une note ou d'un silence (id de l'événement) ; null à la fin. */
  onEvent?: (id: string | null) => void
  /** Temps du décompte (1…n), puis null quand le rythme commence. */
  onCount?: (beat: number | null) => void
  onEnd?: () => void
}

export interface Playback {
  stop: () => void
}

type ToneNS = typeof import('tone')
type ClickSynth = InstanceType<ToneNS['Synth']>

/** Avance de programmation des sons sur leur instant. */
const LOOKAHEAD_S = 0.12
/** Délai avant le premier temps. */
const LEAD_S = 0.25

let click: ClickSynth | null = null
function clickSynth(T: ToneNS): ClickSynth {
  click ??= new T.Synth({
    oscillator: { type: 'triangle' },
    envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 },
    volume: -12,
  }).toDestination()
  return click
}

export function playRhythm(ex: RhythmExercise, bpm: number, cb: PlaybackCallbacks = {}): Playback {
  const spb = 60 / bpm
  const countIn = ex.beats
  const total = exerciseBeats(ex)
  const timers: ReturnType<typeof setTimeout>[] = []
  let stopped = false
  let release: (() => void) | null = null

  void (async () => {
    const audio = soundOn.value ? await pianoForScheduling() : null
    if (stopped) return
    const perfOrigin = performance.now() + LEAD_S * 1000
    const audioOrigin = audio ? audio.Tone.now() + LEAD_S : 0
    const at = (beat: number, fn: () => void, early = 0) => {
      const ms = perfOrigin + (beat * spb - early) * 1000 - performance.now()
      timers.push(setTimeout(fn, Math.max(0, ms)))
    }
    if (audio) {
      const { Tone: T, sampler, name } = audio
      const metro = clickSynth(T)
      release = () => sampler.releaseAll()
      for (let b = 0; b < countIn + total; b++) {
        const accent = b < countIn ? b === 0 : (b - countIn) % ex.beats === 0
        at(b, () => metro.triggerAttackRelease(accent ? 'A6' : 'E6', 0.03, audioOrigin + b * spb), LOOKAHEAD_S)
      }
      for (const e of ex.events) {
        if (e.rest || !e.pitch) continue
        const p = e.pitch
        const start = countIn + e.start
        at(start, () => sampler.triggerAttackRelease(name(p), e.beats * spb * 0.92, audioOrigin + start * spb), LOOKAHEAD_S)
      }
    }
    for (let b = 0; b < countIn; b++) at(b, () => cb.onCount?.(b + 1))
    at(countIn, () => cb.onCount?.(null))
    for (const e of ex.events) at(countIn + e.start, () => cb.onEvent?.(e.id))
    at(countIn + total, () => cb.onEvent?.(null))
    at(countIn + total + 0.5, () => {
      stopped = true
      cb.onEnd?.()
    })
  })()

  return {
    stop() {
      if (stopped) return
      stopped = true
      timers.forEach(clearTimeout)
      release?.()
    },
  }
}
