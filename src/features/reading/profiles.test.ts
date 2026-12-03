import { beforeEach, describe, expect, it } from 'vitest'
import {
  activeProfile,
  addProfile,
  cleanProfileName,
  loadProfiles,
  MAX_PROFILES,
  mergeProfiles,
  nextProfileName,
  parseProfiles,
  removeProfile,
  renameProfile,
  saveProfiles,
  selectProfile,
  updateActiveSettings,
  type ProfileStore,
} from './profiles'
import { DEFAULT_SETTINGS, saveSettings, type ReadingSettings } from './settings'

const KEY = 'sheet-music:reading-profiles'
const bass: ReadingSettings = { ...DEFAULT_SETTINGS, clefMode: 'bass', maxLeap: Infinity, duration: Infinity }

function store(...names: string[]): ProfileStore {
  return {
    activeId: 'a',
    profiles: names.map((name, i) => ({ id: 'abcdefghijklmnop'[i], name, settings: { ...DEFAULT_SETTINGS } })),
  }
}

beforeEach(() => localStorage.clear())

describe('loadProfiles / saveProfiles', () => {
  it('premier lancement : « Profil 1 » reprend les derniers réglages', () => {
    saveSettings(bass)
    const s = loadProfiles()
    expect(s.profiles).toHaveLength(1)
    expect(activeProfile(s)).toMatchObject({ name: 'Profil 1', settings: bass })
  })
  it('aller-retour, Infinity compris', () => {
    const s = addProfile(loadProfiles(), bass)
    saveProfiles(s)
    expect(loadProfiles()).toEqual(s)
  })
  it('stockage corrompu → profil par défaut', () => {
    localStorage.setItem(KEY, '{oops')
    expect(loadProfiles().profiles).toHaveLength(1)
  })
})

describe('parseProfiles', () => {
  it('écarte les profils invalides ou en double, répare activeId et réglages', () => {
    const s = parseProfiles({
      activeId: 'zz',
      profiles: [
        { id: 'a', name: '  Débutant  ', settings: { clefMode: 'nope', maxLeap: 'free' } },
        { id: 'a', name: 'Doublon', settings: {} },
        { id: 'b', name: '   ', settings: {} },
        { name: 'Sans id' },
        null,
      ],
    })
    expect(s).toEqual({
      activeId: 'a',
      profiles: [{ id: 'a', name: 'Débutant', settings: { ...DEFAULT_SETTINGS, maxLeap: Infinity } }],
    })
  })
  it('rien de valide → null', () => {
    expect(parseProfiles(null)).toBeNull()
    expect(parseProfiles({ profiles: [] })).toBeNull()
    expect(parseProfiles({ profiles: 'x' })).toBeNull()
  })
})

describe('opérations', () => {
  it('nextProfileName prend le plus petit numéro libre', () => {
    expect(nextProfileName(store('Profil 1', 'Profil 3'))).toBe('Profil 2')
    expect(nextProfileName(store('Gammes'))).toBe('Profil 1')
  })
  it('cleanProfileName', () => {
    expect(cleanProfileName('  Fa   grave ')).toBe('Fa grave')
    expect(cleanProfileName('   ')).toBeNull()
    expect(cleanProfileName('x'.repeat(50))).toHaveLength(30)
  })
  it('addProfile copie les réglages et active le nouveau profil', () => {
    const s = addProfile(store('Profil 1'), bass)
    expect(s.profiles).toHaveLength(2)
    expect(activeProfile(s)).toMatchObject({ name: 'Profil 2', settings: bass })
    expect(activeProfile(s).settings.ranges).not.toBe(bass.ranges)
  })
  it(`addProfile s'arrête à ${MAX_PROFILES}`, () => {
    let s = store('Profil 1')
    for (let i = 0; i < MAX_PROFILES + 3; i++) s = addProfile(s, bass)
    expect(s.profiles).toHaveLength(MAX_PROFILES)
  })
  it('selectProfile ignore un id inconnu', () => {
    const s = store('A', 'B')
    expect(selectProfile(s, 'b').activeId).toBe('b')
    expect(selectProfile(s, 'zz')).toBe(s)
  })
  it('updateActiveSettings ne touche que le profil actif', () => {
    const s = updateActiveSettings(selectProfile(store('A', 'B'), 'b'), bass)
    expect(s.profiles[0].settings).toEqual(DEFAULT_SETTINGS)
    expect(s.profiles[1].settings).toEqual(bass)
  })
  it('renameProfile ignore un nom vide', () => {
    expect(renameProfile(store('A'), 'a', ' Lecture rapide ').profiles[0].name).toBe('Lecture rapide')
    expect(renameProfile(store('A'), 'a', '  ').profiles[0].name).toBe('A')
  })
  it('removeProfile : jamais le dernier, le voisin devient actif', () => {
    expect(removeProfile(store('A'), 'a').profiles).toHaveLength(1)
    const s = removeProfile(store('A', 'B', 'C'), 'a')
    expect(s.profiles.map((p) => p.name)).toEqual(['B', 'C'])
    expect(s.activeId).toBe('b')
    const last = removeProfile(selectProfile(store('A', 'B'), 'b'), 'b')
    expect(last.activeId).toBe('a')
  })
})

describe('mergeProfiles', () => {
  it('même nom → réglages remplacés ; nouveau nom → ajouté ; actif du fichier', () => {
    const local = store('A', 'B')
    const imported: ProfileStore = {
      activeId: 'x',
      profiles: [
        { id: 'y', name: 'B', settings: bass },
        { id: 'x', name: 'C', settings: bass },
      ],
    }
    const m = mergeProfiles(local, imported)
    expect(m.profiles.map((p) => [p.id, p.name])).toEqual([
      ['a', 'A'],
      ['b', 'B'],
      ['x', 'C'],
    ])
    expect(m.profiles[1].settings).toEqual(bass)
    expect(m.activeId).toBe('x')
  })
  it('id importé déjà pris par un autre nom → nouvel id', () => {
    const m = mergeProfiles(store('A'), { activeId: 'a', profiles: [{ id: 'a', name: 'Z', settings: bass }] })
    expect(m.profiles).toHaveLength(2)
    expect(m.profiles[1].id).not.toBe('a')
    expect(activeProfile(m).name).toBe('Z')
  })
})
