/** Wo läuft die App? Native Hülle (Tauri), Vorschau als Claude-Artefakt oder normaler Browser. */
interface ArtifactHost { use(name: string): Promise<unknown> }
declare global {
  interface Window { claude?: ArtifactHost; __TAURI_INTERNALS__?: { invoke(cmd: string, args?: unknown): Promise<unknown> } }
}

export const isNative = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
export const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
export const isApple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.userAgent)
export const isPreview = typeof window !== 'undefined' && !isNative && typeof window.claude?.use === 'function'

export async function capability<T>(name: string): Promise<T | null> {
  if (!isPreview) return null
  try { return ((await window.claude!.use(name)) as T) ?? null } catch { return null }
}
export const invoke = <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => window.__TAURI_INTERNALS__!.invoke(cmd, args) as Promise<T>
