import type { AiProvider } from '../platform/ai'
import { introductions } from '../core/breakdown'
import { ANGLES, SIZES } from '../core/shots'
import { hash } from '../core/sketch'
import { textOf, type Shot } from '../core/types'
import { PICTURE, type PictureRequest } from '../../../shared/picture'
import type { Session } from './session.svelte'

/** Verkleinert ein Bild auf die Zielgröße. Die KI zeichnet gern einen Papierrand, `trim` schneidet ihn ab. */
async function fit(src: string, w: number, h: number, trim = 0, quality = 0.82): Promise<string> {
  const img = new Image()
  img.src = src
  await img.decode()
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h)
  const iw = img.naturalWidth * (1 - 2 * trim), ih = img.naturalHeight * (1 - 2 * trim)
  const k = Math.max(w / iw, h / ih)
  g.drawImage(img, (w - img.naturalWidth * k) / 2, (h - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k)
  // Storyboards sind schwarzweiß, das Bildmodell mischt manchmal einen Farbstich hinein.
  g.globalCompositeOperation = 'saturation'
  g.fillStyle = '#808080'; g.fillRect(0, 0, w, h)
  return c.toDataURL('image/jpeg', quality)
}

const FACING = { kamera: 'schaut zur Kamera', links: 'schaut nach links', rechts: 'schaut nach rechts', weg: 'von hinten' }
/** Bild für Claude beschreiben: Einstellung, Personen mit Haltung und Platz, gezeigte Stelle im Skript */
export const askShot = (s: Shot, scene: string[]) => ({
  framing: framing(s), names: s.figures.map((f) => f.name), caption: s.caption,
  stage: s.figures.map((f) => `${f.name} (${f.pose}, ${f.x < 0.4 ? 'links' : f.x > 0.6 ? 'rechts' : 'Mitte'}, ${FACING[f.facing]})`).join(', '),
  covers: s.covers.map((id) => scene.indexOf(id)).filter((i) => i >= 0),
})
const BLOCK = 20
/** Alles, was das gezeichnete Bild bestimmt */
const content = (s: Shot) => JSON.stringify([s.size, s.angle, s.figures, s.set, s.caption, s.exterior, s.night])
const framing = (s: Shot) => `${SIZES.find((x) => x.id === s.size)!.label}, ${ANGLES.find((x) => x.id === s.angle)!.label}`

/**
 * Lässt Bilder einer Szene zeichnen: Claude beschreibt, was zu sehen ist, dann entstehen
 * Figurenbilder als Vorlage und danach die Bilder. Eigene Bilder bleiben unberührt.
 */
export async function drawShots(session: Session, ai: AiProvider, sceneId: string, ids: string[], signal: AbortSignal, step: (text: string) => void): Promise<void> {
  const draw = ai.draw!
  const current = (id: string) => (session.shots[sceneId] ?? []).find((s) => s.id === id)
  /** Ein eigenes Bild darf auch dann nicht verschwinden, wenn es erst während des Zeichnens dazukam. */
  const free = (s: Shot | undefined): s is Shot => !!s && (!s.image || !!s.drawn)
  const put = (id: string, patch: Partial<Shot>) => { session.shots[sceneId] = (session.shots[sceneId] ?? []).map((s) => (s.id === id ? { ...s, ...patch } : s)); session.touch() }
  const list = () => ids.map(current).filter(free).map((s) => $state.snapshot(s) as Shot)
  const scene = session.info.scenes.find((s) => s.id === sceneId)
  if (!scene) return
  const names = [...new Set(list().flatMap((s) => s.figures.map((f) => f.name)))]

  const vague = list().filter((s) => !s.picture)
  const ask = vague.length ? vague : names.some((n) => !session.cast[n]?.about) ? list().slice(0, 1) : []
  // In Blöcken, damit auch lange Szenen durchgehen und Fertiges bei einem Abbruch bleibt
  for (let at = 0; at < ask.length; at += BLOCK) {
    const block = ask.slice(at, at + BLOCK)
    step('Claude beschreibt die Bilder …')
    const intro = introductions(session.elements, names)
    const body = session.elements.slice(scene.from + 1, scene.to)
    const r = await ai.run('pictures', {
      lang: session.lang, instruction: '', title: session.title, heading: scene.title,
      // Aussehen steht oft nur beim ersten Auftritt, vielleicht viele Szenen früher.
      people: names.flatMap((name) => { const about = session.cast[name]?.about ?? intro[name]; return about ? [{ name, about }] : [] }),
      elements: body.map((e) => ({ type: e.type, text: textOf(e) })),
      shots: block.map((s) => askShot(s, body.map((e) => e.id))),
    }, signal)
    signal.throwIfAborted()
    block.forEach((s, i) => {
      const now = current(s.id)
      // Wer das Bild inzwischen geändert hat, soll nicht die alte Beschreibung bekommen.
      if (now && content(now) === content(s)) put(s.id, { picture: r.pictures[i]! })
    })
    for (const l of r.looks) if (!session.cast[l.name]?.about) session.cast[l.name] = { ...session.cast[l.name], about: l.look }
    session.touch()
  }
  const look = (name: string) => session.cast[name]?.about ?? ''

  // In einer Totalen sind Gesichter zu klein, dafür braucht es kein Figurenbild.
  const close = [...new Set(list().filter((s) => s.size !== 'totale').flatMap((s) => s.figures.slice(0, PICTURE.refs).map((f) => f.name)))]
  for (const name of close) {
    if (session.cast[name]?.face || !look(name)) continue
    step(`Figurenbild ${name}`)
    const raw = await draw({ kind: 'figur', size: '', angle: '', picture: '', people: [{ name, look: look(name), pose: '', facing: '', x: 0.5 }], night: false, refs: [], seed: hash(name) }, signal)
    signal.throwIfAborted()
    session.cast[name] = { ...session.cast[name], face: await fit(raw, PICTURE.face, PICTURE.face) }
    session.touch()
  }

  const todo = list().map((s) => s.id)
  for (const [i, id] of todo.entries()) {
    const s = current(id)
    if (!free(s)) continue
    step(`Bild ${i + 1} von ${todo.length}`)
    const before = content(s)
    const people = s.figures.map((f) => ({ name: f.name, look: look(f.name), pose: f.pose, facing: f.facing, x: f.x }))
    const refs = s.size === 'totale' ? [] : people.flatMap((p) => { const image = session.cast[p.name]?.face; return image ? [{ name: p.name, image }] : [] }).slice(0, PICTURE.refs)
    const req: PictureRequest = { kind: 'bild', size: s.size, angle: s.angle, picture: s.picture ?? s.caption, people, night: s.night, refs, seed: hash(s.id + (s.image ? s.image.length : '')) }
    const raw = await draw(req, signal)
    signal.throwIfAborted()
    const image = await fit(raw, 1024, 576, 0.05)
    const now = current(id)
    if (free(now) && content(now) === before) put(id, { image, drawn: true })
  }
}
