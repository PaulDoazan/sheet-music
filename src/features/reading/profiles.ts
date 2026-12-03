/** Profils de réglages de lecture : plusieurs jeux de réglages nommés, un actif. */
import { loadSettings, parseSettings, serializeSettings, type ReadingSettings } from './settings'

export interface Profile {
  id: string
  name: string
  settings: ReadingSettings
}

export interface ProfileStore {
  activeId: string
  profiles: Profile[]
}

const STORAGE_KEY = 'sheet-music:reading-profiles'
export const PROFILE_NAME_MAX = 30
export const MAX_PROFILES = 12

function newId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

export function copySettings(s: ReadingSettings): ReadingSettings {
  return { ...s, ranges: { treble: { ...s.ranges.treble }, bass: { ...s.ranges.bass } } }
}

/** « Profil N » avec le plus petit N libre. */
export function nextProfileName(store: ProfileStore): string {
  const names = new Set(store.profiles.map((p) => p.name))
  let n = 1
  while (names.has(`Profil ${n}`)) n++
  return `Profil ${n}`
}

/** Nom nettoyé (espaces, longueur) ; vide → null. */
export function cleanProfileName(name: string): string | null {
  const n = name.replace(/\s+/g, ' ').trim().slice(0, PROFILE_NAME_MAX).trim()
  return n || null
}

/** Store relu d'une valeur brute ; tolérant. Sans profil valide → null. */
export function parseProfiles(raw: unknown): ProfileStore | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (!Array.isArray(o.profiles)) return null
  const seen = new Set<string>()
  const profiles: Profile[] = []
  for (const p of o.profiles) {
    if (!p || typeof p !== 'object' || profiles.length >= MAX_PROFILES) continue
    const { id, name, settings } = p as Record<string, unknown>
    const cleanName = typeof name === 'string' ? cleanProfileName(name) : null
    if (typeof id !== 'string' || !id || seen.has(id) || !cleanName) continue
    seen.add(id)
    profiles.push({ id, name: cleanName, settings: parseSettings(settings) })
  }
  if (!profiles.length) return null
  const activeId = profiles.some((p) => p.id === o.activeId) ? (o.activeId as string) : profiles[0].id
  return { activeId, profiles }
}

/** Profils enregistrés ; au premier lancement, « Profil 1 » reprend les derniers réglages. */
export function loadProfiles(): ProfileStore {
  try {
    const store = parseProfiles(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'))
    if (store) return store
  } catch {
    /* stockage illisible : on repart des derniers réglages */
  }
  const id = newId()
  return { activeId: id, profiles: [{ id, name: 'Profil 1', settings: loadSettings() }] }
}

export function serializeProfiles(store: ProfileStore): Record<string, unknown> {
  return {
    activeId: store.activeId,
    profiles: store.profiles.map((p) => ({ id: p.id, name: p.name, settings: serializeSettings(p.settings) })),
  }
}

export function saveProfiles(store: ProfileStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeProfiles(store)))
  } catch {
    /* stockage indisponible : on ignore */
  }
}

export function activeProfile(store: ProfileStore): Profile {
  return store.profiles.find((p) => p.id === store.activeId) ?? store.profiles[0]
}

export function selectProfile(store: ProfileStore, id: string): ProfileStore {
  return store.profiles.some((p) => p.id === id) ? { ...store, activeId: id } : store
}

/** Enregistre les réglages dans le profil actif. */
export function updateActiveSettings(store: ProfileStore, settings: ReadingSettings): ProfileStore {
  const id = activeProfile(store).id
  return {
    activeId: id,
    profiles: store.profiles.map((p) => (p.id === id ? { ...p, settings: copySettings(settings) } : p)),
  }
}

/** Nouveau profil (copie des réglages donnés), aussitôt actif ; au-delà de MAX_PROFILES, inchangé. */
export function addProfile(store: ProfileStore, settings: ReadingSettings): ProfileStore {
  if (store.profiles.length >= MAX_PROFILES) return store
  const id = newId()
  const profile = { id, name: nextProfileName(store), settings: copySettings(settings) }
  return { activeId: id, profiles: [...store.profiles, profile] }
}

/** Renomme ; un nom vide est ignoré. */
export function renameProfile(store: ProfileStore, id: string, name: string): ProfileStore {
  const clean = cleanProfileName(name)
  if (!clean) return store
  return { ...store, profiles: store.profiles.map((p) => (p.id === id ? { ...p, name: clean } : p)) }
}

/** Supprime (jamais le dernier) ; si c'était l'actif, son voisin le devient. */
export function removeProfile(store: ProfileStore, id: string): ProfileStore {
  const i = store.profiles.findIndex((p) => p.id === id)
  if (i < 0 || store.profiles.length <= 1) return store
  const profiles = store.profiles.filter((p) => p.id !== id)
  const activeId = store.activeId === id ? profiles[Math.min(i, profiles.length - 1)].id : store.activeId
  return { activeId, profiles }
}

/**
 * Fusion à l'import : un profil importé remplace celui du même nom, les autres s'ajoutent
 * (dans la limite de MAX_PROFILES) ; le profil actif du fichier devient actif.
 */
export function mergeProfiles(local: ProfileStore, imported: ProfileStore): ProfileStore {
  const profiles = [...local.profiles]
  const idFor = new Map<string, string>()
  for (const p of imported.profiles) {
    const i = profiles.findIndex((q) => q.name === p.name)
    if (i >= 0) {
      profiles[i] = { ...profiles[i], settings: copySettings(p.settings) }
      idFor.set(p.id, profiles[i].id)
    } else if (profiles.length < MAX_PROFILES) {
      const id = profiles.some((q) => q.id === p.id) ? newId() : p.id
      profiles.push({ id, name: p.name, settings: copySettings(p.settings) })
      idFor.set(p.id, id)
    }
  }
  return { activeId: idFor.get(imported.activeId) ?? local.activeId, profiles }
}
