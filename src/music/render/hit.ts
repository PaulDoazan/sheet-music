import { LINE_SPACING } from './layout'

export const HIT_X = 14
export const HIT_Y = 2.5 * LINE_SPACING

/**
 * Élément touché : proche de sa tête en x et en y (sinon on pose un point) ;
 * le plus proche l'emporte, l'écart vertical comptant moitié (les têtes d'un accord partagent leur x).
 */
export function hitElement<T extends { x: number; y: number }>(elems: T[], lx: number, ly: number): T | null {
  let hit: T | null = null
  let best = Infinity
  for (const el of elems) {
    const dx = Math.abs(el.x - lx)
    const dy = Math.abs(el.y - ly)
    if (dx >= HIT_X || dy >= HIT_Y) continue
    const d = dx + dy / 2
    if (d < best) {
      best = d
      hit = el
    }
  }
  return hit
}
