import { history } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { Fragment, Slice, type Node } from 'prosemirror-model'
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { cueName } from '../core/character'
import { parseFountain, toFountain } from '../core/fountain'
import { looksLikeHeading } from '../core/heading'
import { contdText, layoutScript, moreText, type Layout } from '../core/layout'
import { NON_PRINTING, uid, type FormatId, type Lang } from '../core/types'
import { buildKeymap, type EditorHooks } from './commands'
import { attrsOf, fromDoc, schema, toNode } from './schema'

/**
 * Eindeutige IDs: Teilen und Einfügen verdoppeln sie, Bilder und Auszüge hängen aber daran.
 * Bei doppelten IDs behält sie der Absatz mit Text, dann der schon vorhandene, dann der erste.
 * So nimmt eine ausgeschnittene Szene ihr Storyboard mit, und eine Kopie bekommt eigene IDs.
 */
const ids = new Plugin({
  appendTransaction(trs, old, state) {
    if (!trs.some((t) => t.docChanged)) return null
    const known = new Set<Node>()
    old.doc.forEach((n) => known.add(n))
    const owner = new Map<string, { index: number; rank: number }>()
    state.doc.forEach((n, _pos, index) => {
      const { id } = attrsOf(n)
      if (!id) return
      const rank = (n.content.size ? 2 : 0) + (known.has(n) ? 1 : 0)
      const best = owner.get(id)
      if (!best || rank > best.rank) owner.set(id, { index, rank })
    })
    const tr = state.tr
    state.doc.forEach((n, pos, index) => { if (owner.get(attrsOf(n).id)?.index !== index) tr.setNodeAttribute(pos, 'id', uid()) })
    return tr.docChanged ? tr.setMeta('addToHistory', false) : null
  },
})

/** Wird aus getippter Handlung eine Überschrift („INT. “) oder aus Dialog eine Klammer, wechselt der Typ von selbst. */
const autoformat = new Plugin({
  appendTransaction(trs, old, state) {
    if (!trs.some((t) => t.docChanged) || trs.some((t) => t.getMeta('history$') || t.getMeta('paste') || t.getMeta('setType'))) return null
    if (old.doc.childCount !== state.doc.childCount) return null
    const { $from, empty } = state.selection
    if (!empty || $from.depth < 1) return null
    const node = $from.node(1)
    const index = $from.index(0)
    const before = old.doc.child(index)
    const a = attrsOf(node)
    if (attrsOf(before).type !== a.type || attrsOf(before).id !== a.id) return null
    const text = node.textContent, prev = before.textContent
    const pos = $from.before(1)
    const to = (type: string) => state.tr.setNodeMarkup(pos, undefined, { ...a, type })
    if (a.type === 'action') {
      if (looksLikeHeading(text) && !looksLikeHeading(prev)) return to('scene')
      if (/^(?:CUT|DISSOLVE|FADE|SMASH CUT)[\p{L} ]* TO:$|^(?:SCHNITT|BLENDE)[\p{L} ]*:$/u.test(text) && text !== prev) return to('transition')
    }
    if (a.type === 'dialogue' && text === '(' && !prev) {
      const tr = to('parenthetical')
      return tr.insertText(')', pos + 2).setSelection(state.selection.map(tr.doc, tr.mapping.slice(0, 1)))
    }
    return null
  },
})

export interface ViewOptions { format: FormatId; lang: Lang; sceneNumbers: boolean; paged: boolean; fresh: ReadonlySet<string> }
export interface PageState { layout: Layout; deco: DecorationSet; options: ViewOptions }
export const pageKey = new PluginKey<PageState>('seiten')

function breakDom(layout: Layout, i: number, options: ViewOptions, indent: number): HTMLElement {
  const b = layout.breaks[i]!
  const f = layout.format
  const top = f.top / 12, bottom = (f.pageH - f.top - f.rows * 12) / 12
  const el = document.createElement('span')
  el.className = 'pagebreak'
  el.contentEditable = 'false'
  el.setAttribute('aria-hidden', 'true')
  if (!options.paged) {
    el.classList.add('flow')
    el.textContent = `Seite ${b.page}`
    return el
  }
  el.style.setProperty('--fill', `${b.rowsLeft + bottom}em`)
  el.style.setProperty('--head', `${top + (b.contd !== null ? 1 : 0)}em`)
  el.style.setProperty('--indent', `${indent}`)
  const part = (cls: string, text: string, top?: string) => {
    const s = document.createElement('span')
    s.className = cls
    s.textContent = text
    // Über CSSOM statt style-Attribut, das die Content-Security-Policy der nativen App sperrt.
    if (top) s.style.top = top
    el.append(s)
  }
  if (b.more) part('pb-more', moreText(options.lang))
  part('pb-gap', '')
  part('pb-number', `${b.page}.`, `calc(${b.rowsLeft + bottom}em + var(--gap) + ${f.numberTop / 12}em)`)
  if (b.contd !== null) part('pb-contd', contdText(cueName(b.contd), options.lang))
  return el
}

function build(state: EditorState, options: ViewOptions): PageState {
  const elements = fromDoc(state.doc)
  const layout = layoutScript(elements.map((e) => ({ type: e.type, text: e.runs.map((r) => r.text).join(''), breakBefore: e.breakBefore })), options.format)
  const pos: number[] = []
  state.doc.forEach((_n, p) => pos.push(p))
  const list: Decoration[] = []
  const pageTop = new Set<number>([elements.findIndex((e) => !NON_PRINTING.has(e.type))])
  layout.breaks.forEach((b, i) => {
    const e = elements[b.el]!
    if (options.paged && b.offset === 0) pageTop.add(b.el)
    // Fließansicht: Marke nur zwischen Absätzen, damit die Eingabe auf Android ungestört bleibt.
    const inside = options.paged && b.offset > 0
    const at = inside ? pos[b.el]! + 1 + b.offset : pos[b.el]! + (b.offset > 0 ? state.doc.child(b.el).nodeSize : 0)
    list.push(Decoration.widget(at, () => breakDom(layout, i, options, inside ? layout.format.blocks[e.type].indent : 0), {
      side: -1, ignoreSelection: true, marks: [],
      key: `${b.page}|${b.rowsLeft}|${b.more}|${b.contd}|${inside ? e.type : ''}|${options.paged}|${options.format}|${options.lang}`,
    }))
  })
  let scene = 0
  elements.forEach((e, i) => {
    const attrs: Record<string, string> = {}
    const cls: string[] = []
    if (e.type === 'scene') { scene++; if (options.sceneNumbers) attrs['data-number'] = e.sceneNumber ?? String(scene) }
    if (pageTop.has(i)) cls.push('page-top')
    if (options.fresh.has(e.id)) { cls.push('fresh'); attrs.style = `--n:${[...options.fresh].indexOf(e.id)}` }
    if (!e.runs.length) cls.push('empty')
    if (cls.length) attrs.class = cls.join(' ')
    if (Object.keys(attrs).length) list.push(Decoration.node(pos[i]!, pos[i]! + state.doc.child(i).nodeSize, attrs))
  })
  return { layout, deco: DecorationSet.create(state.doc, list), options }
}

function pages(initial: ViewOptions) {
  return new Plugin<PageState>({
    key: pageKey,
    state: {
      init: (_c, state) => build(state, initial),
      apply(tr, prev, _old, state) {
        const meta = tr.getMeta(pageKey) as Partial<ViewOptions> | 'refresh' | undefined
        if (!tr.docChanged && !meta) return prev
        // Während der Eingabe über eine IME bleiben die Marken stehen, sonst bricht das Zeichenfenster ab.
        if (tr.docChanged && !meta && tr.getMeta('composition') !== undefined) return { ...prev, deco: prev.deco.map(tr.mapping, tr.doc) }
        return build(state, meta && meta !== 'refresh' ? { ...prev.options, ...meta } : prev.options)
      },
    },
    props: {
      decorations: (state) => pageKey.getState(state)?.deco,
      handleDOMEvents: {
        compositionend(view) { setTimeout(() => { if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(pageKey, 'refresh')) }, 30); return false },
      },
    },
  })
}

const clipboard = new Plugin({
  props: {
    // Word und Webseiten brechen ihren Quelltext um. Das sind keine Zeilenumbrüche im Text.
    transformPastedHTML(html) {
      if (html.includes('data-pm-slice')) return html
      const doc = new DOMParser().parseFromString(html, 'text/html')
      const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) {
        const t = walk.currentNode as Text
        t.data = t.data.replace(/[ \t\r\n]+/g, ' ')
        if (!t.previousSibling || t.previousSibling.nodeName === 'BR') t.data = t.data.trimStart()
      }
      return doc.body.innerHTML
    },
    clipboardTextParser(text, $context) {
      const clean = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
      if (!clean.includes('\n')) return new Slice(Fragment.from(clean ? schema.text(clean, $context.marks()) : null), 0, 0)
      const nodes = parseFountain(clean, true).elements.map(toNode)
      return new Slice(Fragment.from(nodes), 0, 0)
    },
    clipboardTextSerializer(slice) {
      if (slice.content.childCount < 2) return slice.content.textBetween(0, slice.content.size, '\n')
      const els = fromDoc(schema.nodes.doc!.create(null, slice.content))
      return toFountain(els).trimEnd()
    },
  },
})

export function buildPlugins(options: ViewOptions, hooks: EditorHooks): Plugin[] {
  return [keymap(buildKeymap(hooks)), autoformat, ids, history({ newGroupDelay: 600 }), pages(options), clipboard]
}
