import { cueNames } from './character'
import { parseHeading, stripTone, type Heading, type StripTone } from './heading'
import { eighths, layoutScript, toLayoutElements, type Layout } from './layout'
import { textOf, type Project, type SceneMeta, type ScriptElement } from './types'

export interface SceneInfo {
  /** ID der Überschrift; leer für Text vor der ersten Szene */
  id: string
  number: string
  title: string
  heading: Heading
  tone: StripTone
  /** Bereich im Elemente-Array, `to` exklusiv */
  from: number
  to: number
  page: number
  eighths: number
  /** Sprechende Figuren in Reihenfolge des ersten Einsatzes */
  speaking: string[]
  /** Im Text erwähnt oder von Hand ergänzt, aber ohne Dialog */
  silent: string[]
  props: string[]
  extras: string[]
}

export interface CastInfo { name: string; scenes: string[]; cues: number; words: number; silentScenes: string[] }
export interface LocationInfo { name: string; subs: string[]; scenes: string[]; places: string[]; times: string[]; eighths: number }
export interface PropInfo { name: string; scenes: string[] }

export interface Breakdown {
  scenes: SceneInfo[]
  cast: CastInfo[]
  locations: LocationInfo[]
  props: PropInfo[]
  extras: PropInfo[]
  pages: number
  eighths: number
}

const words = (s: string) => s.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu)?.length ?? 0
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Kommt der Name als ganzes Wort vor? „UTE“ steckt nicht in „Heute“. */
const nameRe = (n: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(n)}(?:s|S)?(?![\\p{L}\\p{N}])`, 'iu')
export const mentions = (name: string, text: string) => nameRe(name).test(text)
/** Der Absatz, in dem eine Figur zum ersten Mal auftritt; dort steht meist, wie sie aussieht. */
export function introductions(elements: ScriptElement[], names: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const n of names) {
    const own = elements.filter((e) => e.type === 'action').map(textOf).filter((t) => mentions(n, t))
    // In Versalien steht der Name nach Drehbuchregel genau beim ersten Auftritt.
    const first = own.find((t) => t.includes(n.toUpperCase())) ?? own[0]
    if (first) out[n] = first.slice(0, 300)
  }
  return out
}
export const emptyMeta = (): SceneMeta => ({ props: [], extras: [], silent: [] })

export function sceneRanges(elements: ScriptElement[]): { from: number; to: number }[] {
  const starts: number[] = []
  elements.forEach((e, i) => { if (e.type === 'scene') starts.push(i) })
  return starts.map((from, k) => ({ from, to: starts[k + 1] ?? elements.length }))
}

export function breakdown(project: Project, layout?: Layout): Breakdown {
  const { elements } = project
  const lay = layout ?? layoutScript(toLayoutElements(elements), project.format)
  const ranges = sceneRanges(elements)
  const known = new Set<string>()
  for (const e of elements) if (e.type === 'character') cueNames(textOf(e)).forEach((n) => known.add(n))
  const matchers = [...known].map((n) => [n, nameRe(n)] as const)

  const cast = new Map<string, CastInfo>()
  const castOf = (name: string) => {
    let c = cast.get(name)
    if (!c) cast.set(name, (c = { name, scenes: [], cues: 0, words: 0, silentScenes: [] }))
    return c
  }
  const locations = new Map<string, LocationInfo>()
  const props = new Map<string, PropInfo>()
  const extras = new Map<string, PropInfo>()
  const add = (map: Map<string, PropInfo>, name: string, scene: string) => {
    const key = name.trim().toLowerCase()
    if (!key) return
    const p = map.get(key) ?? { name: name.trim(), scenes: [] }
    if (!p.scenes.includes(scene)) p.scenes.push(scene)
    map.set(key, p)
  }

  const scenes: SceneInfo[] = ranges.map(({ from, to }, k) => {
    const head = elements[from]!
    const heading = parseHeading(textOf(head))
    const number = head.sceneNumber ?? String(k + 1)
    const meta = project.scenes[head.id] ?? emptyMeta()
    const speaking: string[] = []
    let silentText = ''
    let current: string[] = []
    for (let i = from + 1; i < to; i++) {
      const e = elements[i]!
      const text = textOf(e)
      if (e.type === 'character') {
        current = cueNames(text)
        for (const n of current) { castOf(n).cues++; if (!speaking.includes(n)) speaking.push(n) }
      } else if (e.type === 'dialogue') current.forEach((n) => { castOf(n).words += words(text) })
      else if (e.type === 'action' || e.type === 'shot') { silentText += '\n' + text; current = [] }
    }
    const silent = matchers.filter(([n, re]) => !speaking.includes(n) && re.test(silentText)).map(([n]) => n)
    for (const n of meta.silent.map((s) => s.toUpperCase())) if (!speaking.includes(n) && !silent.includes(n)) silent.push(n)

    speaking.forEach((n) => castOf(n).scenes.push(number))
    silent.forEach((n) => { const c = castOf(n); c.scenes.push(number); c.silentScenes.push(number) })
    meta.props.forEach((p) => add(props, p, number))
    meta.extras.forEach((p) => add(extras, p, number))

    const box = lay.boxes[from]!
    const nextBox = to < elements.length ? lay.boxes[to]! : null
    const len = eighths(box.page, box.row, nextBox?.page ?? lay.pages, nextBox?.row ?? lay.lastRow, lay.format.rows)

    const locName = heading.location.toUpperCase()
    if (locName) {
      const l = locations.get(locName) ?? { name: locName, subs: [], scenes: [], places: [], times: [], eighths: 0 }
      l.scenes.push(number)
      l.eighths += len
      const sub = heading.sub.toUpperCase()
      if (sub && !l.subs.includes(sub)) l.subs.push(sub)
      if (heading.place && !l.places.includes(heading.place)) l.places.push(heading.place)
      const time = heading.time.toUpperCase()
      if (time && !l.times.includes(time)) l.times.push(time)
      locations.set(locName, l)
    }
    return {
      id: head.id, number, title: textOf(head), heading, tone: stripTone(heading), from, to,
      page: box.page, eighths: len, speaking, silent, props: meta.props, extras: meta.extras,
    }
  })

  return {
    scenes,
    cast: [...cast.values()].sort((a, b) => b.words - a.words || b.scenes.length - a.scenes.length),
    locations: [...locations.values()].sort((a, b) => b.eighths - a.eighths),
    props: [...props.values()], extras: [...extras.values()],
    pages: lay.pages,
    eighths: scenes.reduce((n, s) => n + s.eighths, 0),
  }
}

/** CSV mit Semikolon, damit Excel und Numbers in deutscher Einstellung die Spalten erkennen. */
export function breakdownCsv(b: Breakdown): string {
  // Führende =, +, -, @ würden Tabellenprogramme als Formel lesen.
  const cell = (v: string | number) => {
    let s = String(v)
    if (/^[=+\-@]/.test(s)) s = "'" + s
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const rows: (string | number)[][] = [['Szene', 'Innen/Außen', 'Ort', 'Unterort', 'Tageszeit', 'Seite', 'Achtel', 'Sprechende Figuren', 'Ohne Dialog', 'Komparsen', 'Requisiten']]
  for (const s of b.scenes) {
    rows.push([s.number, s.heading.place, s.heading.location, s.heading.sub, s.heading.time, s.page, s.eighths, s.speaking.join(', '), s.silent.join(', '), s.extras.join(', '), s.props.join(', ')])
  }
  return '\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n'
}
