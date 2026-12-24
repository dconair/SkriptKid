import { SAMPLE_ID, sampleProject } from '../core/sample'
import type { Project } from '../core/types'
import { isVoice } from '../core/voices'

const isJpeg = (url: string | undefined) => !!url?.startsWith('data:image/jpeg;base64,/9j/')
const dataUrl = async (name: string): Promise<string | undefined> => {
  try {
    const res = await fetch(new URL(`sample/${name}.jpg`, document.baseURI))
    if (!res.ok) return undefined
    const blob = await res.blob()
    const url = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => no(r.error); r.readAsDataURL(new Blob([blob], { type: 'image/jpeg' })) })
    // Die native Hülle beantwortet fehlende Dateien mit der Startseite und Status 200.
    return isJpeg(url) ? url : undefined
  } catch { return undefined }
}

/** Beispielskript samt gezeichneten Bildern. Sie entstanden mit demselben Bildmodell und Auftrag wie in der App. */
export async function loadSample(): Promise<Project> {
  const p = sampleProject()
  const scenes = Object.values(p.shots)
  await Promise.all([
    ...Object.keys(p.cast).map(async (n) => { const face = await dataUrl(n.toLowerCase()); if (face) p.cast[n] = { ...p.cast[n], face } }),
    ...scenes.flatMap((list, i) => list.map(async (s, k) => { const image = await dataUrl(`${i + 1}${String.fromCharCode(97 + k)}`); if (image) Object.assign(s, { image, drawn: true }) })),
  ])
  return p
}

/** Ein älteres Beispiel bekommt nur, was fehlt: Bilder, Aussehen, Stimmen. Alles Eigene bleibt. */
export async function refreshSample(p: Project): Promise<Project> {
  if (p.id !== SAMPLE_ID || Object.values(p.shots).flat().some((s) => isJpeg(s.image))) return p
  const now = await loadSample()
  const fresh = new Map(Object.values(now.shots).flat().map((s) => [s.size + s.caption, s]))
  for (const list of Object.values(p.shots)) for (const s of list) {
    const n = fresh.get(s.size + s.caption)
    // Eigene Bilder und Zeichnungen bleiben, wie sie sind.
    if (n?.image && !s.strokes.length && (!s.image || (s.drawn && !isJpeg(s.image)))) Object.assign(s, { image: n.image, drawn: true })
  }
  for (const [name, c] of Object.entries(now.cast)) if (p.cast[name]) p.cast[name] = { ...c, ...p.cast[name], voice: isVoice(p.cast[name].voice) ? p.cast[name].voice : c.voice, face: isJpeg(p.cast[name].face) ? p.cast[name].face : c.face }
  return p
}
