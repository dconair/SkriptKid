import type { EditorState } from 'prosemirror-state'
import { cueName } from '../core/character'
import { hasPlace, parseHeading, placeWord } from '../core/heading'
import type { Lang } from '../core/types'
import { attrsOf } from './schema'
import { current, previousSpeaker } from './commands'

/** `exact`: Der getippte Text ist schon ein vollständiger Name. Dann übernimmt Enter nichts ungefragt. */
export interface Suggestions { items: Suggestion[]; exact: boolean }
export interface Suggestion { label: string; hint?: string; from: number; to: number; insert: string }

const TIMES: Record<Lang, string[]> = { de: ['TAG', 'NACHT', 'MORGEN', 'ABEND'], en: ['DAY', 'NIGHT', 'MORNING', 'EVENING'] }
const upper = (s: string) => s.toUpperCase()

export function suggest(state: EditorState, lang: Lang): Suggestions {
  let exact = false
  const items = find()
  return { items, exact }

  function find(): Suggestion[] {
  const cur = current(state)
  if (!cur || !state.selection.empty) return []
  const size = cur.node.content.size
  if (cur.offset !== size) return []
  const text = cur.node.textContent
  const start = cur.pos + 1
  const all = (insert: string, hint?: string): Suggestion => ({ label: insert.trim(), hint, from: start, to: start + size, insert })

  if (cur.type === 'character') {
    const typed = upper(text.trimStart())
    if (typed.includes('(')) {
      const open = text.lastIndexOf('(')
      const part = upper(text.slice(open))
      return ['(OFF)', '(V.O.)', '(AM TELEFON)'].filter((x) => x.startsWith(part) && x !== part).map((x) => ({ label: x, from: start + open, to: start + size, insert: x }))
    }
    const counts = new Map<string, number>()
    state.doc.forEach((n, _p, i) => {
      if (i === cur.index || attrsOf(n).type !== 'character') return
      const name = cueName(n.textContent)
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1 + i / 1e6)
    })
    exact = counts.has(typed)
    const reply = previousSpeaker(state, cur.index)
    return [...counts.keys()].filter((n) => n.startsWith(typed) && n !== typed)
      .sort((a, b) => Number(b === reply) - Number(a === reply) || counts.get(b)! - counts.get(a)!)
      .slice(0, 6).map((n) => all(n))
  }

  if (cur.type === 'scene') {
    const typed = upper(text)
    if (!hasPlace(text)) {
      const opts = (['INT', 'EXT', 'INT/EXT'] as const).map((p) => placeWord(p, lang) + ' ')
      return opts.filter((o) => o.startsWith(typed) || (lang === 'de' && (typed === 'I' || typed === 'E' || typed === 'A') && o[0] === (typed === 'E' ? 'A' : typed))).map((o) => all(o))
    }
    const h = parseHeading(text)
    const dash = text.match(/\s[-–—]+\s*([^-–—]*)$/)
    if (dash && h.location) {
      const part = upper(dash[1]!.trimStart())
      const from = start + size - dash[1]!.trimStart().length
      const lead = /\s$/.test(text) || part ? '' : ' '
      return TIMES[lang].filter((t) => t.startsWith(part) && t !== part).map((t) => ({ label: t, from, to: start + size, insert: lead + t }))
    }
    const prefix = text.match(/^\S+\s*/)![0]
    const part = upper(text.slice(prefix.length))
    const places = new Map<string, number>()
    state.doc.forEach((n, _p, i) => {
      if (i === cur.index || attrsOf(n).type !== 'scene') return
      const x = parseHeading(n.textContent)
      const name = upper([x.location, x.sub].filter(Boolean).join(' – '))
      if (name) places.set(name, (places.get(name) ?? 0) + 1)
    })
    exact = places.has(part)
    return [...places.keys()].filter((n) => n.startsWith(part) && n !== part).sort((a, b) => places.get(b)! - places.get(a)!)
      .slice(0, 6).map((n) => ({ label: n, from: start + prefix.length, to: start + size, insert: (/\s$/.test(prefix) ? '' : ' ') + n + ' – ' }))
  }

  if (cur.type === 'transition') {
    const typed = upper(text)
    const opts = lang === 'de' ? ['SCHNITT AUF:', 'ÜBERBLENDUNG:', 'SCHWARZBLENDE.', 'AUFBLENDE:'] : ['CUT TO:', 'DISSOLVE TO:', 'FADE OUT.', 'FADE IN:']
    return opts.filter((o) => o.startsWith(typed) && o !== typed).map((o) => all(o))
  }
  return []
  }
}
