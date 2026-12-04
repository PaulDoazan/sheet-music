import { describe, expect, it } from 'vitest'
import { hitElement } from './hit'

describe('hitElement', () => {
  const elems = [
    { id: 'a', x: 100, y: 50 },
    { id: 'b', x: 120, y: 70 },
  ]
  it('touche la note la plus proche, près de sa tête', () => {
    expect(hitElement(elems, 104, 52)?.id).toBe('a')
    expect(hitElement(elems, 113, 72)?.id).toBe('b')
  })
  it('accord (même x) : la tête la plus proche en y', () => {
    const chord = [
      { id: 'c', x: 100, y: 60 },
      { id: 'e', x: 100, y: 50 },
      { id: 'g', x: 100, y: 40 },
    ]
    expect(hitElement(chord, 102, 49)?.id).toBe('e')
    expect(hitElement(chord, 98, 38)?.id).toBe('g')
  })
  it('loin verticalement : pas de sélection (on pose un point entre/au-dessus)', () => {
    expect(hitElement(elems, 110, 10)).toBeNull()
    expect(hitElement(elems, 101, 90)).toBeNull()
  })
})
