import type { CastEntry, Project, Shot } from '../core/types'

/** Kleine Hülle um IndexedDB. Fällt auf Arbeitsspeicher zurück, wenn der Browser Speicher verweigert. */
const memory = new Map<string, unknown>()
let handle: Promise<IDBDatabase | null> | null = null
export let persistent = true

function open(): Promise<IDBDatabase | null> {
  handle ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open('skriptkid', 2)
      req.onupgradeneeded = () => {
        const have = req.result.objectStoreNames
        if (!have.contains('projects')) req.result.createObjectStore('projects', { keyPath: 'id' })
        if (!have.contains('settings')) req.result.createObjectStore('settings')
        if (!have.contains('images')) req.result.createObjectStore('images')
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = req.onblocked = () => { persistent = false; resolve(null) }
    } catch { persistent = false; resolve(null) }
  })
  return handle
}

async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const db = await open()
  if (!db) return undefined
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode)
    const req = fn(tx.objectStore(store))
    tx.oncomplete = () => resolve(req.result)
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Speichern fehlgeschlagen'))
  })
}

/**
 * Bilder liegen getrennt vom Skript. Gespeichert wird bei jeder Tipppause, und ein gezeichnetes
 * Storyboard ist schnell mehrere Megabyte groß; so schreibt jedes Bild nur einmal.
 */
const REF = 'bild:'
/** Zuletzt gespeicherte Bilder je Skript: Schlüssel → Inhalt */
const written = new Map<string, Map<string, string>>()
const imageKey = (project: string, name: string) => `${project}/${name}`

function split(p: Project): { slim: Project; images: Map<string, string> } {
  const images = new Map<string, string>()
  const out = (name: string, data: string) => { const key = imageKey(p.id, name); images.set(key, data); return REF + key }
  const shots = Object.fromEntries(Object.entries(p.shots).map(([k, l]) => [k, l.map((s): Shot => (s.image ? { ...s, image: out(s.id, s.image) } : s))]))
  const cast = Object.fromEntries(Object.entries(p.cast).map(([k, c]): [string, CastEntry] => [k, c.face ? { ...c, face: out(`figur-${k}`, c.face) } : c]))
  return { slim: { ...p, shots, cast }, images }
}
async function join(p: Project): Promise<Project> {
  const db = await open()
  const wanted = [...Object.values(p.shots ?? {}).flat().map((s) => s.image), ...Object.values(p.cast ?? {}).map((c) => c.face)].filter((x): x is string => !!x?.startsWith(REF)).map((x) => x.slice(REF.length))
  if (!db || !wanted.length) return p
  const found = new Map<string, string>()
  await new Promise<void>((ok, no) => {
    const tx = db.transaction('images', 'readonly'), store = tx.objectStore('images')
    for (const key of wanted) { const r = store.get(key); r.onsuccess = () => { if (typeof r.result === 'string') found.set(key, r.result) } }
    tx.oncomplete = () => ok(); tx.onerror = () => no(tx.error ?? new Error('Bilder nicht lesbar'))
  })
  written.set(p.id, found)
  const real = (v: string | undefined) => (v?.startsWith(REF) ? found.get(v.slice(REF.length)) : v)
  return {
    ...p,
    shots: Object.fromEntries(Object.entries(p.shots).map(([k, l]) => [k, l.map((s) => (s.image ? { ...s, image: real(s.image) } : s))])),
    cast: Object.fromEntries(Object.entries(p.cast).map(([k, c]) => [k, c.face ? { ...c, face: real(c.face) } : c])),
  }
}

export async function listProjects(): Promise<Project[]> {
  const all = (await run<Project[]>('projects', 'readonly', (s) => s.getAll())) ?? [...memory.values()].filter((v): v is Project => !!v && typeof v === 'object' && 'elements' in v)
  return (await Promise.all(all.map(join))).sort((a, b) => b.updatedAt - a.updatedAt)
}
export async function saveProject(p: Project): Promise<void> {
  const db = await open()
  if (!db) { memory.set(p.id, p); return }
  const { slim, images } = split(p)
  const old = written.get(p.id) ?? new Map<string, string>()
  await new Promise<void>((ok, no) => {
    // Ein Vorgang für beides: Nie steht ein Verweis ohne sein Bild da.
    const tx = db.transaction(['projects', 'images'], 'readwrite'), store = tx.objectStore('images')
    for (const [key, data] of images) if (old.get(key) !== data) store.put(data, key)
    for (const key of old.keys()) if (!images.has(key)) store.delete(key)
    tx.objectStore('projects').put(slim)
    tx.oncomplete = () => ok()
    tx.onerror = tx.onabort = () => no(tx.error ?? new Error('Speichern fehlgeschlagen'))
  })
  written.set(p.id, images)
}
export async function deleteProject(id: string): Promise<void> {
  memory.delete(id)
  written.delete(id)
  await run('images', 'readwrite', (s) => s.delete(IDBKeyRange.bound(`${id}/`, `${id}/\uffff`)))
  await run('projects', 'readwrite', (s) => s.delete(id))
}
export async function getSetting<T>(key: string): Promise<T | undefined> {
  return ((await run<T>('settings', 'readonly', (s) => s.get(key))) ?? (memory.get('set:' + key) as T | undefined))
}
export async function setSetting(key: string, value: unknown): Promise<void> {
  memory.set('set:' + key, value)
  await run('settings', 'readwrite', (s) => s.put(value, key))
}
