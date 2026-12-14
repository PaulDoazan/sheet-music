import { describe, expect, it } from 'vitest'
import router from './router'

describe('router', () => {
  it('résout les routes principales', () => {
    expect(router.resolve('/').name).toBe('home')
    expect(router.resolve('/read').name).toBe('read')
    expect(router.resolve('/read/melody').name).toBe('melody')
    expect(router.resolve('/read/rhythm').name).toBe('rhythm')
    expect(router.resolve('/play/rhythm').name).toBe('rhythm-play')
    expect(router.resolve('/?clef=treble&level=3').name).toBe('home')
    expect(router.resolve('/play').name).toBe('play')
    expect(router.resolve('/scores').name).toBe('scores')
    expect(router.resolve('/scores/abc').name).toBe('editor')
  })

  it('envoie un ancien lien de lecture avec réglages vers le menu Mélodie', async () => {
    await router.push('/read?clef=bass&dur=60')
    expect(router.currentRoute.value.name).toBe('melody')
    expect(router.currentRoute.value.query.clef).toBe('bass')
  })

  it("redirige une URL inconnue vers l'accueil", async () => {
    await router.push('/nimporte')
    expect(router.currentRoute.value.name).toBe('home')
  })
})
