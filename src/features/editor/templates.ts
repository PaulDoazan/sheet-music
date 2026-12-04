import { LINE_MEASURES, type Clef, type Score, type Staff } from '@/music/model'

export type TemplateId = 'standard' | 'piano'

interface StaffDef {
  name: string
  clef: Clef
  clefOctave?: -1
  program: number
}

const VOICE = 53 // General MIDI « Voice Oohs » (n° 54 dans la norme, 0-based ici)

/** Modèles proposés ; on ajoute ensuite des voix (portées lues en même temps) depuis l'éditeur. */
export const TEMPLATES: { id: TemplateId; label: string; hint: string; staves: StaffDef[] }[] = [
  { id: 'standard', label: 'Standard', hint: '1 portée, + des voix', staves: [{ name: 'Voix 1', clef: 'treble', program: VOICE }] },
  {
    id: 'piano',
    label: 'Piano',
    hint: 'Sol + Fa',
    staves: [
      { name: 'Main droite', clef: 'treble', program: 0 },
      { name: 'Main gauche', clef: 'bass', program: 0 },
    ],
  },
]

export function uid(prefix = ''): string {
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

export function createScore(templateId: TemplateId, title = 'Sans titre'): Score {
  const t = TEMPLATES.find((x) => x.id === templateId) ?? TEMPLATES[0]
  const staves: Staff[] = t.staves.map((d) => ({
    id: uid('s'),
    name: d.name,
    clef: d.clef,
    ...(d.clefOctave ? { clefOctave: d.clefOctave } : {}),
    program: d.program,
    voices: [{ id: uid('v'), notes: [], measures: Array.from({ length: LINE_MEASURES }, () => []) }],
  }))
  return {
    id: uid('score-'),
    title,
    bpm: 80,
    timeSignature: [4, 4],
    staves,
    measureCount: LINE_MEASURES,
    updatedAt: Date.now(),
  }
}
