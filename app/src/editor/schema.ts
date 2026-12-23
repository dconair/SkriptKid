import { Schema, type Mark, type Node } from 'prosemirror-model'
import { ELEMENT_TYPES, uid, type ElementType, type Run, type ScriptElement } from '../core/types'

export interface ElAttrs { type: ElementType; id: string; dual: boolean; sceneNumber: string | null; breakBefore: boolean }

const readType = (v: string | null): ElementType => ((ELEMENT_TYPES as readonly string[]).includes(v ?? '') ? (v as ElementType) : 'action')

export const schema = new Schema({
  nodes: {
    doc: { content: 'el+' },
    el: {
      content: 'text*',
      whitespace: 'pre',
      defining: true,
      attrs: { type: { default: 'action' }, id: { default: '' }, dual: { default: false }, sceneNumber: { default: null }, breakBefore: { default: false } },
      parseDOM: [
        { tag: 'p[data-type]', getAttrs: (d) => ({ type: readType(d.getAttribute('data-type')), id: d.getAttribute('data-id') ?? '', dual: d.hasAttribute('data-dual'), sceneNumber: d.getAttribute('data-scene'), breakBefore: d.hasAttribute('data-break') }) },
        { tag: 'p' }, { tag: 'h1' }, { tag: 'h2' }, { tag: 'h3' }, { tag: 'li' }, { tag: 'div' },
      ],
      toDOM: (n) => ['p', { class: `el el-${n.attrs.type}`, 'data-type': n.attrs.type, 'data-id': n.attrs.id, ...(n.attrs.dual && { 'data-dual': '' }), ...(n.attrs.sceneNumber && { 'data-scene': n.attrs.sceneNumber }), ...(n.attrs.breakBefore && { 'data-break': '' }) }, 0],
    },
    text: {},
  },
  marks: {
    b: { parseDOM: [{ tag: 'strong' }, { tag: 'b' }, { style: 'font-weight=bold' }, { style: 'font-weight=700' }], toDOM: () => ['strong', 0] },
    i: { parseDOM: [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }], toDOM: () => ['em', 0] },
    u: { parseDOM: [{ tag: 'u' }, { style: 'text-decoration=underline' }], toDOM: () => ['u', 0] },
  },
})

export const attrsOf = (n: Node) => n.attrs as ElAttrs

export function toNode(e: ScriptElement): Node {
  const content = e.runs.filter((r) => r.text).map((r) => {
    const marks: Mark[] = []
    if (r.b) marks.push(schema.marks.b!.create())
    if (r.i) marks.push(schema.marks.i!.create())
    if (r.u) marks.push(schema.marks.u!.create())
    return schema.text(r.text, marks)
  })
  return schema.nodes.el!.create({ type: e.type, id: e.id || uid(), dual: !!e.dual, sceneNumber: e.sceneNumber ?? null, breakBefore: !!e.breakBefore }, content)
}

export function toDoc(elements: ScriptElement[]): Node {
  const list = elements.length ? elements : [{ id: uid(), type: 'scene' as const, runs: [] }]
  return schema.nodes.doc!.create(null, list.map(toNode))
}

const cache = new WeakMap<Node, ScriptElement>()
export function fromNode(n: Node): ScriptElement {
  let hit = cache.get(n)
  if (hit) return hit
  const a = attrsOf(n)
  const runs: Run[] = []
  n.forEach((t) => {
    const has = (m: string) => t.marks.some((x) => x.type.name === m)
    runs.push({ text: t.text ?? '', ...(has('b') && { b: true }), ...(has('i') && { i: true }), ...(has('u') && { u: true }) })
  })
  hit = { id: a.id, type: a.type, runs, ...(a.dual && { dual: true }), ...(a.sceneNumber && { sceneNumber: a.sceneNumber }), ...(a.breakBefore && { breakBefore: true }) }
  cache.set(n, hit)
  return hit
}

export function fromDoc(doc: Node): ScriptElement[] {
  const out: ScriptElement[] = []
  doc.forEach((n) => out.push(fromNode(n)))
  return out
}
