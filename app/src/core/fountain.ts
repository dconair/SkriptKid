import { cueExtension } from './character'
import { looksLikeHeading } from './heading'
import { el, textOf, UPPERCASE, type ElementType, type Run, type ScriptElement } from './types'

export interface ParsedScript {
  title: string
  author: string
  contact: string
  draft: string
  extra: [string, string][]
  elements: ScriptElement[]
}

const TITLE_KEY = /^([\p{L}][\p{L} ]{0,30}):\s*(.*)$/u
/** Nur diese Schlüssel eröffnen ein Titelblatt, sonst würde „Oskar: Hallo“ oder „FADE IN:“ verschluckt. */
const TITLE_START = /^(?:title|titel|credit|authors?|autor(?:in|en)?|source|quelle|vorlage|draft(?: date)?|fassung|contact|kontakt|copyright|revision|notes|format):/i
/** Überschriften, die Fountain ohne führenden Punkt erkennt */
const NATIVE_HEADING = /^(?:INT|EXT|EST|INT\.?\/EXT|I\/E)(?:\.|\s)/i

/** *kursiv*, **fett**, _unterstrichen_ und \-Escapes in Läufe übersetzen */
export function parseInline(src: string): Run[] {
  const runs: Run[] = []
  let b = false, i = false, u = false
  let buf = ''
  const flush = () => {
    if (!buf) return
    runs.push({ text: buf, ...(b && { b }), ...(i && { i }), ...(u && { u }) })
    buf = ''
  }
  const closes = (mark: string, from: number): boolean => {
    let p = from
    for (;;) {
      p = src.indexOf(mark, p)
      if (p < 0) return false
      const nl = src.indexOf('\n', from)
      if (nl >= 0 && nl < p) return false
      if (src[p - 1] !== '\\' && !/\s/.test(src[p - 1] ?? ' ')) return true
      p += mark.length
    }
  }
  let k = 0
  while (k < src.length) {
    const c = src[k]!
    if (c === '\\' && /[*_\\~!@.>#=[\]]/.test(src[k + 1] ?? '')) { buf += src[k + 1]; k += 2; continue }
    if (c === '*') {
      let n = 1
      while (n < 3 && src[k + n] === '*') n++
      const mark = '*'.repeat(n)
      const open = !(n === 1 ? i : n === 2 ? b : b && i)
      const next = src[k + n] ?? ' '
      if (open ? !/\s/.test(next) && closes(mark, k + n + 1) : true) {
        flush()
        if (n !== 2) i = !i
        if (n !== 1) b = !b
        k += n
        continue
      }
      buf += mark; k += n
      continue
    }
    if (c === '_') {
      const next = src[k + 1] ?? ' '
      if (u || (!/\s/.test(next) && closes('_', k + 2))) { flush(); u = !u; k++; continue }
    }
    buf += c
    k++
  }
  flush()
  return runs
}

const escapeInline = (s: string) => s.replace(/\\/g, '\\\\').replace(/([*_])/g, '\\$1')

export function serializeInline(runs: Run[]): string {
  return runs.map((r) => {
    const lead = r.text.match(/^\s*/)![0]
    const core = r.text.trim()
    if (!core) return r.text
    const trail = r.text.slice(lead.length + core.length)
    let s = escapeInline(core)
    const stars = (r.b ? 2 : 0) + (r.i ? 1 : 0)
    if (stars) s = '*'.repeat(stars) + s + '*'.repeat(stars)
    if (r.u) s = '_' + s + '_'
    return lead + s + trail
  }).join('')
}

const isUpper = (s: string) => /\p{L}/u.test(s) && s === s.toUpperCase()

/** `fragment`: Ausschnitt ohne Titelblatt, etwa aus der Zwischenablage */
export function parseFountain(input: string, fragment = false): ParsedScript {
  let src = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const out: ParsedScript = { title: '', author: '', contact: '', draft: '', extra: [], elements: [] }

  // Boneyard und Notizen herauslösen, damit sie den Absatzfluss nicht stören.
  const stash: string[] = []
  src = src.replace(/\/\*[\s\S]*?\*\/|\[\[[\s\S]*?\]\]/g, (m) => {
    stash.push(m)
    return `\uE000${stash.length - 1}\uE001`
  })
  const lines = src.split('\n')
  let n = 0

  while (n < lines.length && !lines[n]!.trim()) n++
  if (!fragment && TITLE_START.test(lines[n] ?? '')) {
    let key = ''
    const pairs: [string, string[]][] = []
    while (n < lines.length && lines[n]!.trim()) {
      const line = lines[n]!
      const m = /^\s/.test(line) ? null : line.match(TITLE_KEY)
      if (m) { key = m[1]!.toLowerCase(); pairs.push([key, m[2]!.trim() ? [m[2]!.trim()] : []]) }
      else if (pairs.length) pairs[pairs.length - 1]![1].push(line.trim())
      n++
    }
    for (const [k, v] of pairs) {
      const text = v.join('\n')
      const plain = parseInline(text).map((r) => r.text).join('')
      if (k === 'title' || k === 'titel') out.title = plain
      else if (k === 'author' || k === 'authors' || k === 'autor') out.author = plain
      else if (k === 'contact' || k === 'kontakt') out.contact = plain
      else if (k === 'draft date' || k === 'draft' || k === 'fassung') out.draft = plain
      else out.extra.push([k, text])
    }
  }

  const push = (type: ElementType, text: string, extra: Partial<ScriptElement> = {}) => {
    const notes: string[] = []
    const clean = text.replace(/\uE000(\d+)\uE001/g, (_, d: string) => { notes.push(stash[Number(d)]!); return '' })
    const body = notes.length ? clean.replace(/[ \t]{2,}/g, ' ').trim() : clean
    if (body || !notes.length) {
      const e = el(type, '', extra)
      e.runs = parseInline(body)
      if (pendingBreak) { e.breakBefore = true; pendingBreak = false }
      out.elements.push(e)
    }
    for (const raw of notes) {
      const inner = raw.startsWith('[[') ? raw.slice(2, -2).trim() : raw
      out.elements.push(el('note', inner))
    }
  }
  let pendingBreak = false
  let action: string[] = []
  const flushAction = () => {
    if (action.length) push('action', action.join('\n').replace(/\t/g, '    '))
    action = []
  }

  while (n < lines.length) {
    const raw = lines[n]!
    const line = raw.trim()
    const prevBlank = n === 0 || !lines[n - 1]!.trim() || !action.length
    const nextLine = lines[n + 1] ?? ''
    const nextBlank = !nextLine.trim()

    if (!line) { flushAction(); n++; continue }
    if (/^={3,}$/.test(line)) { flushAction(); pendingBreak = true; n++; continue }
    if (/^=(?!=)/.test(line)) { flushAction(); push('synopsis', line.slice(1).trim()); n++; continue }
    if (/^#/.test(line)) { flushAction(); push('section', line.replace(/^#\s*/, '')); n++; continue }
    if (/^!/.test(line)) { action.push(raw.replace('!', '')); n++; continue }

    const forcedHeading = /^\.(?!\.)[\p{L}\p{N}]/u.test(line)
    if (prevBlank && (forcedHeading || (looksLikeHeading(line) && nextBlank))) {
      flushAction()
      let text = forcedHeading ? line.slice(1) : line
      const num = text.match(/\s*#([\p{L}\p{N}.\-)]+)#\s*$/u)
      if (num) text = text.slice(0, num.index).trim()
      push('scene', text, num ? { sceneNumber: num[1] } : {})
      n++
      continue
    }
    if (/^>.*<$/.test(line)) { flushAction(); push('centered', line.slice(1, -1).trim()); n++; continue }
    if (/^>/.test(line)) { flushAction(); push('transition', line.slice(1).trim()); n++; continue }
    if (prevBlank && nextBlank && isUpper(line) && /(?:TO|ZU|AUF|BLENDE):$/.test(line) && !/:\s+$/.test(raw)) {
      flushAction(); push('transition', line); n++; continue
    }

    const forcedCue = line.startsWith('@')
    const cueText = line.replace(/^@/, '').replace(/\^$/, '').trim()
    const cueCore = cueText.replace(/\([^)]*\)/g, '').trim()
    if (prevBlank && !nextBlank && (forcedCue || isUpper(cueCore))) {
      flushAction()
      push('character', cueText, line.endsWith('^') ? { dual: true } : {})
      n++
      let speech: string[] = []
      const flushSpeech = () => { if (speech.length) push('dialogue', speech.join('\n')); speech = [] }
      while (n < lines.length) {
        const l = lines[n]!
        // Zwei Leerzeichen halten eine Leerzeile im Dialog offen.
        if (!l.trim()) { if (l.length >= 2) { speech.push(''); n++; continue } break }
        const t = l.trim()
        if (/^\(.*\)(?:\s*\uE000\d+\uE001)*$/.test(t)) { flushSpeech(); push('parenthetical', t) }
        else speech.push(t.replace(/^~\s*/, ''))
        n++
      }
      flushSpeech()
      continue
    }
    action.push(raw)
    n++
  }
  flushAction()
  return out
}

export interface FountainMeta { title?: string; author?: string; contact?: string; draft?: string; extra?: [string, string][] }

export function toFountain(elements: ScriptElement[], meta: FountainMeta = {}): string {
  const head: string[] = []
  const field = (key: string, value?: string) => {
    if (!value?.trim()) return
    const v = value.trim().split('\n')
    head.push(v.length > 1 ? `${key}:\n${v.map((l) => '    ' + l).join('\n')}` : `${key}: ${v[0]}`)
  }
  field('Title', meta.title)
  field('Author', meta.author)
  field('Draft date', meta.draft)
  field('Contact', meta.contact)
  for (const [k, v] of meta.extra ?? []) field(k[0]!.toUpperCase() + k.slice(1), v)

  const body: string[] = []
  elements.forEach((e, idx) => {
    const plain = textOf(e)
    let s = serializeInline(UPPERCASE.has(e.type) ? e.runs.map((r) => ({ ...r, text: r.text.toUpperCase() })) : e.runs)
    if (e.breakBefore) body.push('', '===')
    const next = elements.slice(idx + 1).find((x) => x.type !== 'note')
    switch (e.type) {
      case 'scene': {
        const forced = !NATIVE_HEADING.test(plain.trim())
        body.push('', (forced ? '.' : '') + s.trim() + (e.sceneNumber ? ` #${e.sceneNumber}#` : ''))
        break
      }
      case 'action': case 'shot': {
        const p = plain.trim()
        const risky = /^[.!@>~#=]/.test(p) || looksLikeHeading(p) || (isUpper(p.split('\n')[0] ?? '') && p !== '')
        body.push('', risky ? '!' + s : s)
        break
      }
      case 'character': {
        const ext = cueExtension(plain)
        const name = plain.slice(0, plain.length - ext.length).trim()
        const speaks = next?.type === 'dialogue' || next?.type === 'parenthetical'
        const natural = isUpper(name.toUpperCase()) && !/^[@!.>]/.test(name)
        body.push('', (natural && speaks ? '' : '@') + s.trim() + (e.dual ? ' ^' : ''))
        break
      }
      case 'parenthetical': body.push(/^\(.*\)$/.test(s.trim()) ? s.trim() : `(${s.trim()})`); break
      case 'dialogue': body.push(s.split('\n').map((l) => l || '  ').join('\n')); break
      case 'transition': body.push('', /TO:$/.test(s) ? s : '> ' + s); break
      case 'centered': body.push('', `> ${s} <`); break
      case 'section': body.push('', (s.startsWith('#') ? '#' : '# ') + s); break
      case 'synopsis': body.push('', '= ' + s); break
      case 'note': {
        const raw = plain.startsWith('/*') ? plain : `[[${plain}]]`
        // Mitten im Dialogblock ans Zeilenende setzen, eine Leerzeile würde den Block beenden.
        const before = elements.slice(0, idx).findLast((x) => x.type !== 'note')
        const inside = before && ['character', 'parenthetical', 'dialogue'].includes(before.type) && (next?.type === 'dialogue' || next?.type === 'parenthetical')
        if (inside) body[body.length - 1] += ' ' + raw
        else body.push('', raw)
        break
      }
    }
  })
  const text = body.join('\n').replace(/^\n+/, '')
  return (head.length ? head.join('\n') + '\n\n' : '') + text + '\n'
}
