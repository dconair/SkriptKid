import { capability, invoke, isNative, isPreview } from './host'

interface Downloads { save(r: { filename: string; data: Blob }): Promise<unknown> }
const PREVIEW_OK = /\.(?:pdf|txt|csv|json|png|jpg|zip)$/i

/** Datei speichern. Liefert den Hinweis für die Oberfläche oder null, wenn abgebrochen wurde. */
export async function saveFile(name: string, data: Uint8Array | string, mime: string): Promise<string | null> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  if (isNative) {
    const ext = name.split('.').pop()!
    const path = await invoke<string | null>('plugin:dialog|save', { options: { defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] } })
    if (!path) return null
    await writeNative(path, bytes)
    return `${name} gespeichert`
  }
  const blob = new Blob([bytes as BlobPart], { type: mime })
  if (isPreview) {
    const dl = await capability<Downloads>('downloads')
    if (!dl) throw new Error('Speichern ist in dieser Ansicht nicht möglich.')
    // Die Vorschau lässt nur bekannte Endungen zu.
    const filename = PREVIEW_OK.test(name) ? name : name + '.txt'
    try { await dl.save({ filename, data: blob }) } catch (e) {
      if ((e as { code?: string })?.code === 'declined') return null
      throw new Error('Speichern ist in dieser Ansicht nicht möglich.')
    }
    return filename === name ? `${name} gespeichert` : `Als ${filename} gespeichert. Entferne „.txt“, um die Datei zu öffnen.`
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  return `${name} gespeichert`
}

async function writeNative(path: string, bytes: Uint8Array): Promise<void> {
  const { writeFile } = await import('@tauri-apps/plugin-fs')
  await writeFile(path, bytes)
}

export const safeName = (title: string) => title.trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Skript'
