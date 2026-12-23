import { cueNames } from './character'
import { textOf, type Project, type ScriptElement, type Shot } from './types'

/** Annahme für gesprochenen Dialog; Quellen nennen 90 bis 160 Wörter pro Minute. */
export const WORDS_PER_MINUTE = 130
const LINE_PAUSE = 0.45
/** Eigene Annahme: lesbare Handlung läuft etwa so schnell wie zügiges Lesen. */
const ACTION_WORDS_PER_SECOND = 3.2

export interface SpokenLine { elementId: string; character: string; text: string; seconds: number }
export type Beat = { kind: 'line'; line: SpokenLine } | { kind: 'pause'; seconds: number }
export interface TimedShot { shot: Shot; start: number; seconds: number; beats: Beat[] }

const count = (s: string) => s.split(/\s+/).filter(Boolean).length
export const speechSeconds = (text: string) => Math.max(0.8, (count(text) / WORDS_PER_MINUTE) * 60) + (text.match(/[.!?…]/g)?.length ?? 0) * 0.15
export const actionSeconds = (text: string) => Math.max(2, Math.min(12, count(text) / ACTION_WORDS_PER_SECOND))

/** Wer spricht welches Dialog-Element? */
export function speakers(elements: ScriptElement[]): Map<string, string> {
  const map = new Map<string, string>()
  let who = ''
  for (const e of elements) {
    if (e.type === 'character') who = cueNames(textOf(e))[0] ?? ''
    else if (e.type === 'dialogue') { if (who) map.set(e.id, who) }
    else if (e.type !== 'parenthetical' && e.type !== 'note') who = ''
  }
  return map
}

/** `measured` enthält die echte Dauer bereits gesprochener Zeilen, sie ersetzt die Schätzung. */
export function shotBeats(shot: Shot, elements: Map<string, ScriptElement>, who: Map<string, string>, measured?: ReadonlyMap<string, number>): Beat[] {
  const beats: Beat[] = []
  for (const id of shot.covers) {
    const e = elements.get(id)
    if (!e) continue
    const text = textOf(e).trim()
    if (e.type === 'dialogue' && text) {
      beats.push({ kind: 'line', line: { elementId: id, character: who.get(id) ?? '', text, seconds: measured?.get(id) ?? speechSeconds(text) } }, { kind: 'pause', seconds: LINE_PAUSE })
    } else if ((e.type === 'action' || e.type === 'shot') && text) beats.push({ kind: 'pause', seconds: actionSeconds(text) })
  }
  const spoken = beats.reduce((n, b) => n + (b.kind === 'line' ? b.line.seconds : b.seconds), 0)
  // Feste Dauer: Rest als Pause anhängen, gesprochenen Text aber nie abschneiden.
  if (shot.seconds !== undefined && beats.every((b) => b.kind === 'pause')) return [{ kind: 'pause', seconds: shot.seconds }]
  if (shot.seconds !== undefined && shot.seconds > spoken) beats.push({ kind: 'pause', seconds: shot.seconds - spoken })
  if (!beats.length) beats.push({ kind: 'pause', seconds: shot.seconds ?? 2.5 })
  return beats
}

export function timeline(project: Project, sceneIds: string[], measured?: ReadonlyMap<string, number>): { shots: TimedShot[]; seconds: number } {
  const byId = new Map(project.elements.map((e) => [e.id, e]))
  const who = speakers(project.elements)
  let start = 0
  const shots: TimedShot[] = []
  for (const id of sceneIds) for (const shot of project.shots[id] ?? []) {
    const beats = shotBeats(shot, byId, who, measured)
    const seconds = beats.reduce((n, b) => n + (b.kind === 'line' ? b.line.seconds : b.seconds), 0)
    shots.push({ shot, start, seconds, beats })
    start += seconds
  }
  return { shots, seconds: start }
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
