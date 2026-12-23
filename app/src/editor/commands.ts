import { baseKeymap, chainCommands, deleteSelection, joinBackward, selectAll, toggleMark } from 'prosemirror-commands'
import { redo, undo } from 'prosemirror-history'
import { Fragment, type Node } from 'prosemirror-model'
import { TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { uid, type ElementType, type ScriptElement } from '../core/types'
import { parseHeading } from '../core/heading'
import { attrsOf, schema, toNode } from './schema'

/** Reihenfolge der Tastenkürzel ⌘1 bis ⌘7, wie in Final Draft */
export const SHORTCUTS: ElementType[] = ['scene', 'action', 'character', 'parenthetical', 'dialogue', 'transition', 'shot']

/** Nächstes Element nach Enter (Voreinstellung von Final Draft 13) */
const AFTER_ENTER: Record<ElementType, ElementType> = {
  scene: 'action', action: 'action', character: 'dialogue', parenthetical: 'dialogue', dialogue: 'action',
  transition: 'scene', shot: 'action', centered: 'action', section: 'action', synopsis: 'action', note: 'action',
}
const ON_TAB: Record<ElementType, ElementType> = {
  scene: 'action', action: 'character', character: 'transition', parenthetical: 'dialogue', dialogue: 'parenthetical',
  transition: 'scene', shot: 'action', centered: 'action', section: 'action', synopsis: 'action', note: 'action',
}
const ON_SHIFT_TAB: Record<ElementType, ElementType> = {
  scene: 'transition', action: 'scene', character: 'action', parenthetical: 'dialogue', dialogue: 'character',
  transition: 'character', shot: 'scene', centered: 'action', section: 'action', synopsis: 'action', note: 'action',
}

export interface Current { node: Node; pos: number; index: number; offset: number; type: ElementType }
export function current(state: EditorState): Current | null {
  const { $from } = state.selection
  if ($from.depth < 1) return null
  const node = $from.node(1)
  return { node, pos: $from.before(1), index: $from.index(0), offset: $from.parentOffset, type: attrsOf(node).type }
}

/** Klammern ergänzen oder wieder entfernen, wenn der Typ wechselt */
function retype(tr: Transaction, pos: number, node: Node, type: ElementType): Transaction {
  const from = attrsOf(node).type
  const text = node.textContent
  if (type === 'parenthetical' && !text.startsWith('(')) {
    tr.insertText('(', pos + 1)
    if (!text.endsWith(')')) tr.insertText(')', pos + 2 + node.content.size)
    if (!text) tr.setSelection(TextSelection.create(tr.doc, pos + 2))
  } else if (from === 'parenthetical' && type !== 'parenthetical' && /^\(.*\)$/s.test(text)) {
    tr.delete(pos + node.content.size, pos + 1 + node.content.size).delete(pos + 1, pos + 2)
  }
  return tr.setNodeMarkup(pos, undefined, { ...attrsOf(tr.doc.nodeAt(pos)!), type })
}

export const setType = (type: ElementType): Command => (state, dispatch) => {
  const { from, to } = state.selection
  const targets: [number, Node][] = []
  state.doc.nodesBetween(from, to, (n, pos) => { if (n.type === schema.nodes.el) targets.push([pos, n]); return false })
  if (!targets.length) return false
  if (dispatch) {
    const tr = state.tr
    for (const [pos, n] of targets) { const p = tr.mapping.map(pos, -1); retype(tr, p, tr.doc.nodeAt(p) ?? n, type) }
    dispatch(tr.scrollIntoView())
  }
  return true
}

/** Neuer Absatz vom gewünschten Typ hinter dem aktuellen */
function openAfter(state: EditorState, cur: Current, type: ElementType, dispatch?: (tr: Transaction) => void): boolean {
  if (!dispatch) return true
  const tr = state.tr
  const end = cur.pos + cur.node.nodeSize
  tr.insert(end, schema.nodes.el!.create({ type, id: uid() }, type === 'parenthetical' ? schema.text('()') : undefined))
  tr.setSelection(TextSelection.create(tr.doc, end + 1 + (type === 'parenthetical' ? 1 : 0)))
  dispatch(tr.scrollIntoView())
  return true
}

/** Sprecher vor dem Dialog, für den schnellen Wechsel im Zwiegespräch */
export function previousSpeaker(state: EditorState, index: number): string {
  const seen: string[] = []
  for (let i = index - 1; i >= 0 && seen.length < 2; i--) {
    const n = state.doc.child(i)
    const a = attrsOf(n)
    if (a.type === 'scene') break
    if (a.type === 'character') { const name = n.textContent.replace(/\s*\([^)]*\)/g, '').trim().toUpperCase(); if (name && !seen.includes(name)) seen.push(name) }
  }
  return seen[1] ?? ''
}

export const enter = (onEmpty: () => void): Command => (state, dispatch) => {
  const cur = current(state)
  if (!cur || !state.selection.empty) return chainCommands(deleteSelection)(state, dispatch)
  const size = cur.node.content.size
  if (size === 0 || (cur.type === 'parenthetical' && cur.node.textContent === '()')) {
    // Leere Zeile: Dialog und Figur lösen sich auf, sonst Elementwahl zeigen.
    if (cur.type !== 'action') {
      if (dispatch) {
        const tr = state.tr
        if (size) tr.delete(cur.pos + 1, cur.pos + 1 + size)
        dispatch(tr.setNodeMarkup(cur.pos, undefined, { ...attrsOf(cur.node), type: 'action' }))
      }
      return true
    }
    onEmpty()
    return true
  }
  const atEnd = cur.offset === size || (cur.type === 'parenthetical' && cur.offset === size - 1 && cur.node.textContent.endsWith(')'))
  if (atEnd) return openAfter(state, cur, AFTER_ENTER[cur.type], dispatch)
  if (!dispatch) return true
  if (cur.offset === 0) {
    // Am Zeilenanfang: leere Zeile davor, der Text behält Typ und ID.
    dispatch(state.tr.insert(cur.pos, schema.nodes.el!.create({ type: cur.type === 'scene' ? 'action' : cur.type, id: uid() })).scrollIntoView())
    return true
  }
  const type = cur.type === 'action' || cur.type === 'dialogue' ? cur.type : AFTER_ENTER[cur.type]
  dispatch(state.tr.split(state.selection.from, 1, [{ type: schema.nodes.el!, attrs: { type, id: uid() } }]).scrollIntoView())
  return true
}

export const tab: Command = (state, dispatch) => {
  const cur = current(state)
  if (!cur) return false
  const size = cur.node.content.size
  if (cur.type === 'scene' && size) {
    const text = cur.node.textContent
    const h = parseHeading(text)
    if (h.place && h.location && !h.time && cur.offset === size) {
      if (dispatch) dispatch(state.tr.insertText(/[-–]\s*$/.test(text) ? ' ' : ' – ', cur.pos + 1 + size))
      return true
    }
    return openAfter(state, cur, 'action', dispatch)
  }
  if (cur.type === 'character' && size) return openAfter(state, cur, 'parenthetical', dispatch)
  if (cur.type === 'parenthetical') return openAfter(state, cur, 'dialogue', dispatch)
  if (cur.type === 'dialogue' && size && cur.offset === size) return openAfter(state, cur, 'parenthetical', dispatch)
  if (cur.type === 'action' && size && cur.offset === size) return openAfter(state, cur, 'character', dispatch)
  return setType(ON_TAB[cur.type])(state, dispatch)
}
export const shiftTab: Command = (state, dispatch) => {
  const cur = current(state)
  return cur ? setType(ON_SHIFT_TAB[cur.type])(state, dispatch) : false
}

/** Am Zeilenanfang erst den Typ auf Handlung zurücksetzen, dann verbinden */
export const backspace: Command = (state, dispatch, view) => {
  const cur = current(state)
  if (!cur || !state.selection.empty) return deleteSelection(state, dispatch)
  if (cur.type === 'parenthetical' && cur.node.textContent === '()' && cur.offset <= 1) {
    if (dispatch) dispatch(state.tr.delete(cur.pos + 1, cur.pos + 3).setNodeMarkup(cur.pos, undefined, { ...attrsOf(cur.node), type: 'dialogue' }))
    return true
  }
  if (cur.offset !== 0) return false
  if (cur.node.content.size === 0 && cur.index > 0) {
    if (dispatch) {
      const tr = state.tr.delete(cur.pos, cur.pos + cur.node.nodeSize)
      dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(cur.pos - 1), -1)).scrollIntoView())
    }
    return true
  }
  if (cur.type !== 'action' && cur.index > 0) return setType('action')(state, dispatch)
  return joinBackward(state, dispatch, view)
}

const newline: Command = (state, dispatch) => {
  if (dispatch) dispatch(state.tr.insertText('\n').scrollIntoView())
  return true
}

export interface EditorHooks {
  /** Enter in leerer Zeile: Elementwahl zeigen */
  onEmpty: () => void
  /** Nach Escape gehört die nächste Tab-Taste dem Browser, sonst wäre der Editor eine Tastaturfalle. */
  leaving: () => boolean
}

export function buildKeymap({ onEmpty, leaving }: EditorHooks): Record<string, Command> {
  const unlessLeaving = (cmd: Command): Command => (state, dispatch, view) => (leaving() ? false : cmd(state, dispatch, view))
  const keys: Record<string, Command> = {
    ...baseKeymap,
    Enter: enter(onEmpty), 'Shift-Enter': newline, Tab: unlessLeaving(tab), 'Shift-Tab': unlessLeaving(shiftTab), Backspace: backspace,
    'Mod-b': toggleMark(schema.marks.b!), 'Mod-i': toggleMark(schema.marks.i!), 'Mod-u': toggleMark(schema.marks.u!),
    'Mod-z': undo, 'Shift-Mod-z': redo, 'Mod-y': redo, 'Mod-a': selectAll,
  }
  SHORTCUTS.forEach((t, i) => { keys[`Mod-${i + 1}`] = setType(t) })
  return keys
}

/** Szene samt Inhalt verschieben; `to` ist der Szenenplatz, vor dem sie landet. */
export function moveScene(state: EditorState, from: number, to: number): Transaction | null {
  const starts: number[] = []
  state.doc.forEach((n, pos) => { if (attrsOf(n).type === 'scene') starts.push(pos) })
  if (from === to || from + 1 === to || starts[from] === undefined) return null
  const start = starts[from]!, end = starts[from + 1] ?? state.doc.content.size
  const target = starts[to] ?? state.doc.content.size
  const slice = state.doc.slice(start, end)
  const tr = state.tr
  tr.insert(target, slice.content)
  tr.delete(tr.mapping.slice(0, 1).map(start, 1), tr.mapping.slice(0, 1).map(end, -1))
  return tr
}

export function insertElements(state: EditorState, elements: ScriptElement[], beforeIndex: number): Transaction {
  let pos = 0
  for (let i = 0; i < beforeIndex && i < state.doc.childCount; i++) pos += state.doc.child(i).nodeSize
  const nodes = elements.map(toNode)
  // Ein noch leeres Dokument wird ersetzt statt ergänzt.
  const blank = state.doc.childCount === 1 && !state.doc.firstChild!.content.size
  const tr = blank ? state.tr.replaceWith(0, state.doc.content.size, Fragment.from(nodes)) : state.tr.insert(pos, Fragment.from(nodes))
  const last = nodes[nodes.length - 1]!
  const at = (blank ? 0 : pos) + nodes.reduce((n, x) => n + x.nodeSize, 0) - 1
  return tr.setSelection(TextSelection.create(tr.doc, last ? at : 1))
}

export function replaceRange(state: EditorState, from: number, to: number, elements: ScriptElement[]): Transaction {
  let start = 0, end = 0
  for (let i = 0; i < to; i++) { const s = state.doc.child(i).nodeSize; if (i < from) start += s; end += s }
  return state.tr.replaceWith(start, end, elements.map(toNode))
}
