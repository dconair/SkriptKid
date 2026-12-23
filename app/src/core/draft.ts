import type { AiElement, AiScene, AiShot } from '../../../shared/ai'
import { formatHeading } from './heading'
import { el, uid, type Lang, type SceneMeta, type ScriptElement, type Shot } from './types'

const SIDE_X = { links: 0.3, mitte: 0.5, rechts: 0.7 }

export function toShots(list: AiShot[], ids: (string | undefined)[], scene: { exterior: boolean; night: boolean }): Shot[] {
  return list.map((s) => {
    const used = new Map<string, number>()
    return {
      id: uid('s'), size: s.size, angle: s.angle, move: s.move, set: s.set, caption: s.caption, strokes: [], ...scene,
      covers: s.covers.map((i) => ids[i]).filter((x): x is string => !!x),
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
  const night = /NACHT|ABEND|NIGHT|EVENING/i.test(ai.heading.time)
  return {
    elements: [head, ...body.filter((e): e is ScriptElement => !!e)],
    meta: { props: ai.props, extras: ai.extras, silent: ai.characters.filter((c) => !c.speaks).map((c) => c.name), synopsis: ai.synopsis },
    shots: toShots(ai.shots, body.map((e) => e?.id), { exterior: ai.heading.place === 'EXT', night }),
  }
}
