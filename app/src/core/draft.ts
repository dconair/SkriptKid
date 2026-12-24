import type { AiElement, AiPerson, AiScene, AiShot, AiTakeScene } from '../../../shared/ai'
import { mentions } from './breakdown'
import { formatHeading } from './heading'
import { el, uid, type CastEntry, type Lang, type SceneMeta, type ScriptElement, type Shot } from './types'

const SIDE_X = { links: 0.3, mitte: 0.5, rechts: 0.7 }

export function toShots(list: AiShot[], ids: (string | string[] | undefined)[], scene: { exterior: boolean; night: boolean }): Shot[] {
  return list.map((s) => {
    const used = new Map<string, number>()
    return {
      id: uid('s'), size: s.size, angle: s.angle, move: s.move, set: s.set, caption: s.caption, strokes: [], ...scene,
      covers: s.covers.flatMap((i) => ids[i] ?? []),
      figures: s.figures.map((f) => {
        // Zwei Figuren auf derselben Seite leicht versetzen
        const n = used.get(f.side) ?? 0
        used.set(f.side, n + 1)
        return { name: f.name, facing: f.facing, pose: f.pose, x: Math.min(0.92, SIDE_X[f.side] + n * 0.16) }
      }),
    }
  })
}

export const toElements = (list: AiElement[]): ScriptElement[] => list.filter((e) => e.text).map((e) => el(e.type, e.text))

export interface SceneDraft { elements: ScriptElement[]; meta: SceneMeta; shots: Shot[] }

/** Vorschlag der KI in fertige Skript-Elemente, Bilder und Auszugsdaten übersetzen */
export function toSceneDraft(ai: AiScene, lang: Lang): SceneDraft {
  const head = el('scene', formatHeading(ai.heading, lang))
  const body = ai.elements.map((e) => (e.text ? el(e.type, e.text) : null))
  return {
    elements: [head, ...body.filter((e): e is ScriptElement => !!e)],
    meta: { props: ai.props, extras: ai.extras, silent: ai.characters.filter((c) => !c.speaks).map((c) => c.name), synopsis: ai.synopsis },
    shots: toShots(ai.shots, body.map((e) => e?.id), light(ai.heading)),
  }
}
const light = (h: AiScene['heading']) => ({ exterior: h.place === 'EXT', night: /NACHT|ABEND|NIGHT|EVENING/i.test(h.time) })

/** Eingesprochene Szene: Jede Replik wird zu Name, Spielanweisung und Dialog. */
export function toTakeDraft(s: AiTakeScene, people: AiPerson[], lang: Lang): SceneDraft {
  const head = el('scene', formatHeading(s.heading, lang))
  const parts = s.lines.map((l) => {
    if (!l.text) return []
    if (l.type !== 'dialogue') return [el(l.type, l.text)]
    return [el('character', l.speaker || (lang === 'de' ? 'WER?' : 'WHO?')), ...(l.note ? [el('parenthetical', `(${l.note})`)] : []), el('dialogue', l.text)]
  })
  const text = s.lines.map((l) => (l.type === 'action' ? l.text : '')).join(' ')
  return {
    elements: [head, ...parts.flat()],
    meta: { props: s.props, extras: s.extras, silent: people.filter((p) => !p.speaks && mentions(p.name, text)).map((p) => p.name), synopsis: s.synopsis },
    shots: toShots(s.shots, parts.map((p) => p.map((e) => e.id)), light(s.heading)),
  }
}

/** Was die KI über Personen weiß, ergänzt die Besetzung. Eigene Angaben bleiben. */
export function learnPeople(cast: Record<string, CastEntry>, people: AiPerson[]): void {
  for (const p of people) {
    const old = cast[p.name]
    const pitch = old?.pitch ?? (p.pitch === 'offen' ? undefined : p.pitch)
    const about = old?.about ?? (p.description || undefined)
    if (pitch !== old?.pitch || about !== old?.about) cast[p.name] = { ...old, ...(pitch && { pitch }), ...(about && { about }) }
  }
}
