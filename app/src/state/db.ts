import type { Project } from '../core/types'

/** Kleine Hülle um IndexedDB. Fällt auf Arbeitsspeicher zurück, wenn der Browser Speicher verweigert. */
const memory = new Map<string, unknown>()
let handle: Promise<IDBDatabase | null> | null = null
export let persistent = true

function open(): Promise<IDBDatabase | null> {
  handle ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open('skriptkid', 1)
      req.onupgradeneeded = () => { req.result.createObjectStore('projects', { keyPath: 'id' }); req.result.createObjectStore('settings') }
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

export async function listProjects(): Promise<Project[]> {
  const all = (await run<Project[]>('projects', 'readonly', (s) => s.getAll())) ?? [...memory.values()].filter((v): v is Project => !!v && typeof v === 'object' && 'elements' in v)
  return all.sort((a, b) => b.updatedAt - a.updatedAt)
}
export async function saveProject(p: Project): Promise<void> {
  if (!(await open())) { memory.set(p.id, p); return }
  await run('projects', 'readwrite', (s) => s.put(p))
}
export async function deleteProject(id: string): Promise<void> {
  memory.delete(id)
  await run('projects', 'readwrite', (s) => s.delete(id))
}
export async function getSetting<T>(key: string): Promise<T | undefined> {
  return ((await run<T>('settings', 'readonly', (s) => s.get(key))) ?? (memory.get('set:' + key) as T | undefined))
}
export async function setSetting(key: string, value: unknown): Promise<void> {
  memory.set('set:' + key, value)
  await run('settings', 'readwrite', (s) => s.put(value, key))
}
