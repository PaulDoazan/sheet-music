/**
 * Son de piano (échantillons Salamander Grand Piano, CC-BY 3.0, dans public/audio/piano).
 * Tone.js et les échantillons ne sont chargés qu'à la demande (début de partie).
 */
import { pitchToMidi, type Pitch } from '@/music/model'
import { soundOn } from './soundPref'

type ToneNS = typeof import('tone')
type Sampler = InstanceType<ToneNS['Sampler']>

const NOTES = ['C', 'Ds', 'Fs', 'A'] as const
/** Un échantillon toutes les tierces mineures, de C1 à C7 (le Sampler transpose entre deux). */
export function sampleUrls(): Record<string, string> {
  const urls: Record<string, string> = {}
  for (let o = 1; o <= 6; o++) for (const n of NOTES) urls[`${n.replace('s', '#')}${o}`] = `${n}${o}.mp3`
  urls.C7 = 'C7.mp3'
  return urls
}

let Tone: ToneNS | null = null
let ready: Promise<Sampler> | null = null

/** Charge Tone.js et les échantillons ; sans effet si déjà fait. Les erreurs sont silencieuses (pas de son). */
export function preloadPiano(): Promise<Sampler | null> {
  ready ??= (async () => {
    const T = (Tone ??= await import('tone'))
    const sampler = new T.Sampler({
      urls: sampleUrls(),
      baseUrl: `${import.meta.env.BASE_URL}audio/piano/`,
      release: 1.2,
      volume: -4,
    }).toDestination()
    await T.loaded()
    return sampler
  })()
  ready.catch(() => {
    ready = null // nouvel essai au prochain appel (réseau revenu)
  })
  return ready.catch(() => null)
}

/**
 * Joue une note. À appeler depuis un geste (tap, clic) : le contexte audio y est débloqué
 * (obligatoire sur iOS). Ne fait rien si le son est coupé ou les échantillons pas encore prêts.
 */
export function playPitch(pitch: Pitch, seconds = 1.2): void {
  playChord([pitch], seconds)
}

/** Joue plusieurs notes ensemble (accord) ; mêmes conditions que `playPitch`. */
export function playChord(pitches: Pitch[], seconds = 1.2): void {
  if (!soundOn.value || !pitches.length) return
  if (Tone && Tone.getContext().state !== 'running') void Tone.start()
  void preloadPiano().then((s) => {
    if (!s || !Tone || !soundOn.value) return
    const T = Tone
    s.triggerAttackRelease(
      pitches.map((p) => T.Frequency(pitchToMidi(p), 'midi').toNote()),
      seconds,
    )
  })
}

/** Nom de note Tone (« C5 », « F#3 »). */
function toneName(p: Pitch): string {
  return `${p.step}${p.alter === 1 ? '#' : p.alter === -1 ? 'b' : ''}${p.octave}`
}

/** Extinction courte au relâchement d'une note tenue : les silences restent audibles. */
const HOLD_RELEASE = 0.12

/**
 * Note tenue (bouton enfoncé) : sonne jusqu'à l'appel de la fonction renvoyée. Mêmes conditions que `playPitch`.
 */
export function holdPitch(pitch: Pitch): () => void {
  if (!soundOn.value) return () => {}
  if (Tone && Tone.getContext().state !== 'running') void Tone.start()
  const name = toneName(pitch)
  let released = false
  let sampler: Sampler | null = null
  void preloadPiano().then((s) => {
    if (!s || released || !soundOn.value) return
    sampler = s
    // la durée d'extinction d'une note est fixée à son attaque
    const prev = s.release
    s.release = HOLD_RELEASE
    s.triggerAttack(name)
    s.release = prev
  })
  return () => {
    released = true
    sampler?.triggerRelease(name)
  }
}

/** Accès direct au piano pour une lecture programmée (relecture d'un rythme) ; null si le son est indisponible. */
export async function pianoForScheduling(): Promise<{ Tone: ToneNS; sampler: Sampler; name: (p: Pitch) => string } | null> {
  const s = await preloadPiano()
  if (!s || !Tone) return null
  // hors d'un geste, le contexte audio peut rester suspendu : on n'attend pas indéfiniment (lecture muette)
  if (Tone.getContext().state !== 'running') await Promise.race([Tone.start(), new Promise((r) => setTimeout(r, 300))])
  if (Tone.getContext().state !== 'running') return null
  return { Tone, sampler: s, name: toneName }
}
