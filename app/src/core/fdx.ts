import { el, textOf, UPPERCASE, type ElementType, type Run, type ScriptElement } from './types'
import type { FountainMeta, ParsedScript } from './fountain'

const TO_FDX: Record<ElementType, string> = {
  scene: 'Scene Heading', action: 'Action', character: 'Character', parenthetical: 'Parenthetical',
  dialogue: 'Dialogue', transition: 'Transition', shot: 'Shot', centered: 'Action',
  section: 'General', synopsis: 'General', note: 'General',
}
const FROM_FDX: Record<string, ElementType> = {
  'scene heading': 'scene', action: 'action', character: 'character', parenthetical: 'parenthetical',
  dialogue: 'dialogue', transition: 'transition', shot: 'shot', general: 'action', 'cast list': 'action',
  'new act': 'centered', 'end of act': 'centered', singing: 'dialogue', lyrics: 'dialogue',
}

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!)

function runsXml(e: ScriptElement): string {
  const runs = e.runs.length ? e.runs : [{ text: '' }]
  return runs.map((r: Run) => {
    const style = [r.b && 'Bold', r.i && 'Italic', r.u && 'Underline'].filter(Boolean).join('+')
    const text = UPPERCASE.has(e.type) ? r.text.toUpperCase() : r.text
    return `<Text${style ? ` Style="${style}"` : ''}>${esc(text)}</Text>`
  }).join('')
}

function paragraph(e: ScriptElement): string {
  const attrs = [
    e.type === 'centered' ? 'Alignment="Center"' : '',
    e.sceneNumber ? `Number="${esc(e.sceneNumber)}"` : '',
    e.breakBefore ? 'StartsNewPage="Yes"' : '',
    `Type="${TO_FDX[e.type]}"`,
  ].filter(Boolean).join(' ')
  return `    <Paragraph ${attrs}>${runsXml(e)}</Paragraph>`
}

export function toFdx(elements: ScriptElement[], meta: FountainMeta = {}): string {
  const out: string[] = []
  // Notizen, Synopsen und Abschnitte haben in FDX kein eigenes Absatzformat und würden gedruckt.
  const printed = elements.filter((e) => e.type !== 'note' && e.type !== 'synopsis' && e.type !== 'section')
  const isSpeech = (e?: ScriptElement) => e?.type === 'dialogue' || e?.type === 'parenthetical'
  let i = 0
  while (i < printed.length) {
    const e = printed[i]!
    if (e.type === 'character') {
      let j = i + 1
      while (isSpeech(printed[j])) j++
      if (printed[j]?.type === 'character' && printed[j]!.dual) {
        let k = j + 1
        while (isSpeech(printed[k])) k++
        out.push('    <Paragraph><DualDialogue>', ...printed.slice(i, k).map((x) => '  ' + paragraph(x)), '    </DualDialogue></Paragraph>')
        i = k
        continue
      }
    }
    out.push(paragraph(e))
    i++
  }
  const line = (t?: string) => (t?.trim() ? t.trim().split('\n').map((l) => `      <Paragraph Alignment="Center"><Text>${esc(l)}</Text></Paragraph>`) : [])
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>',
    '<FinalDraft DocumentType="Script" Template="No" Version="1">',
    '  <Content>', ...out, '  </Content>',
    '  <TitlePage>', '    <Content>',
    ...line(meta.title), ...line(meta.author), ...line(meta.draft), ...line(meta.contact),
    '    </Content>', '  </TitlePage>',
    '</FinalDraft>', '',
  ].join('\n')
}

interface XmlNode { name: string; attrs: Record<string, string>; children: (XmlNode | string)[] }

const unescapeXml = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e: string) => {
  if (e[0] === '#') {
    const code = e[1]!.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
  }
  return ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" } as Record<string, string>)[e] ?? m
})

/** Kleiner XML-Leser für FDX: keine Entitäten-Deklarationen, keine externen Verweise. */
function parseXml(src: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [] }
  const stack = [root]
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1]!
    if (m[1] !== undefined) top.children.push(m[1])
    else if (m[2]) {
      const at = stack.map((s) => s.name).lastIndexOf(m[2])
      if (at > 0) stack.length = at
    } else if (m[3]) {
      const attrs: Record<string, string> = {}
      for (const a of (m[4] ?? '').matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]!] = unescapeXml(a[2] ?? a[3] ?? '')
      const node: XmlNode = { name: m[3], attrs, children: [] }
      top.children.push(node)
      if (!m[5]) stack.push(node)
    } else if (m[6]) top.children.push(unescapeXml(m[6]))
  }
  return root
}

const kids = (n: XmlNode, name: string) => n.children.filter((c): c is XmlNode => typeof c !== 'string' && c.name === name)
const inner = (n: XmlNode): string => n.children.map((c) => (typeof c === 'string' ? c : inner(c))).join('')

export function parseFdx(src: string): ParsedScript {
  const doc = kids(parseXml(src), 'FinalDraft')[0]
  if (!doc) throw new Error('Keine Final-Draft-Datei: Wurzelelement „FinalDraft“ fehlt.')
  const elements: ScriptElement[] = []

  const read = (p: XmlNode, dual: boolean) => {
    const pair = kids(p, 'DualDialogue')[0]
    if (pair) {
      let cues = 0
      for (const q of kids(pair, 'Paragraph')) {
        if (q.attrs.Type === 'Character') cues++
        read(q, cues === 2 && q.attrs.Type === 'Character')
      }
      return
    }
    let type = FROM_FDX[(p.attrs.Type ?? 'Action').toLowerCase()] ?? 'action'
    if (type === 'action' && p.attrs.Alignment === 'Center') type = 'centered'
    const runs: Run[] = kids(p, 'Text').map((t) => {
      const style = t.attrs.Style ?? ''
      return {
        text: inner(t),
        ...(/Bold/.test(style) && { b: true }), ...(/Italic/.test(style) && { i: true }), ...(/Underline/.test(style) && { u: true }),
      }
    }).filter((r) => r.text)
    if (!runs.length && type !== 'action') return
    const e = el(type, '')
    e.runs = runs
    if (type === 'scene' && p.attrs.Number) e.sceneNumber = p.attrs.Number
    if (p.attrs.StartsNewPage === 'Yes') e.breakBefore = true
    if (dual) e.dual = true
    if (textOf(e).trim()) elements.push(e)
  }
  for (const p of kids(kids(doc, 'Content')[0] ?? doc, 'Paragraph')) read(p, false)

  const tp = kids(doc, 'TitlePage')[0]
  const titleLines = tp
    ? kids(kids(tp, 'Content')[0] ?? tp, 'Paragraph').map((p) => kids(p, 'Text').map(inner).join('').trim()).filter(Boolean)
    : []
  return { title: titleLines[0] ?? '', author: titleLines[1] ?? '', contact: '', draft: '', extra: [], elements }
}
