import type { Pitch } from '@/music/model'

/** Destination d'une note glissée : dans un accord (`chordWith` = une note du groupe) ou avant `beforeId` (null = fin). */
export interface MoveTarget {
  staff: number
  measure: number
  pitch: Pitch | null
  chordWith?: string
  beforeId?: string | null
}
