import { EditorState, TextSelection, type Transaction } from 'prosemirror-state'
import { closeHistory, redo, redoDepth, undo, undoDepth } from 'prosemirror-history'
import type { EditorView } from 'prosemirror-view'
import { breakdown, emptyMeta, type Breakdown, type SceneInfo } from '../core/breakdown'
import type { SceneDraft } from '../core/draft'
import type { Layout } from '../core/layout'
import type { AiTake } from '../../../shared/ai'
import { lookOf, type Look } from '../core/sketch'
import { textOf, type CastEntry, type ElementType, type FormatId, type Lang, type Project, type SceneMeta, type ScriptElement, type Shot } from '../core/types'
import { current, insertElements, moveScene, replaceRange, setType } from '../editor/commands'
import { buildPlugins, pageKey } from '../editor/plugins'
import { fromDoc, toDoc } from '../editor/schema'
import { saveProject } from './db'

/** Ein geöffnetes Skript: Text (ProseMirror) plus Storyboard, Auszugsdaten und Besetzung. */
export class Session {
  readonly id: string
  title = $state('')
  author = $state('')
  contact = $state('')
  draft = $state('')
  lang = $state<Lang>('de')
  format = $state<FormatId>('a4')
  sceneNumbers = $state(false)
  sample = false
  private extra?: [string, string][]
  shots = $state<Record<string, Shot[]>>({})
  scenes = $state<Record<string, SceneMeta>>({})
  cast = $state<Record<string, CastEntry>>({})

  elements = $state.raw<ScriptElement[]>([])
  layout = $state.raw<Layout>(null!)
  info = $state.raw<Breakdown>(null!)
  /** Position der Schreibmarke */
  type = $state<ElementType>('action')
  elementIndex = $state(0)
  canUndo = $state(false)
  canRedo = $state(false)
  saved = $state<'ja' | 'nein' | 'fehler'>('ja')
  /** Zählt Änderungen am Editorzustand, damit Vorschläge neu berechnet werden */
  tick = $state(0)
  pickerOpen = $state(false)

  editor: EditorState
  view: EditorView | null = null
  leaving = false
  private paged = true
  private fresh: ReadonlySet<string> = new Set()
  private infoTimer = 0
  private saveTimer = 0
  /** Nach dem Schließen darf eine späte Antwort nichts mehr überschreiben. */
  private closed = false
  /** Eingesprochenes und der geordnete Vorschlag. Gehört zum Skript, damit ein Blick ins Storyboard nichts löscht. */
  talk = $state<{ text: string; take: AiTake | null; /** Was bei einem langen Diktat noch zu ordnen ist */ rest: string }>({ text: '', take: null, rest: '' })
  /** Beschreibung für „Erfinden“ */
  idea = $state({ text: '' })
  /** Was beim Weitersprechen in eine bestehende Szene kam; folgt dem Text beim Rückgängigmachen. */
  private joined: { scene: string; elements: string[]; shots: Shot[]; needs: Pick<SceneMeta, 'props' | 'extras' | 'silent'>; live: boolean }[] = []
  private changes = 0
  private written = 0

  constructor(p: Project) {
    this.id = p.id
    this.title = p.title; this.author = p.author; this.contact = p.contact; this.draft = p.draft
    this.lang = p.lang; this.format = p.format; this.sceneNumbers = p.sceneNumbers; this.sample = !!p.sample; this.extra = p.extra
    this.shots = p.shots; this.scenes = p.scenes; this.cast = p.cast
    const doc = toDoc(p.elements)
    this.editor = EditorState.create({ doc, plugins: buildPlugins(this.options(), { onEmpty: () => { this.pickerOpen = true }, leaving: () => this.leaving }) })
    this.read()
    this.info = breakdown(this.project(), this.layout)
  }

  private options() {
    return { format: this.format, lang: this.lang, sceneNumbers: this.sceneNumbers, paged: this.paged, fresh: this.fresh }
  }

  private read() {
    this.elements = fromDoc(this.editor.doc)
    this.layout = pageKey.getState(this.editor)!.layout
  }

  dispatch = (tr: Transaction) => {
    this.editor = this.editor.apply(tr)
    this.view?.updateState(this.editor)
    if (tr.docChanged) { this.read(); this.followJoined(); this.touch() }
    else if (tr.getMeta(pageKey)) this.layout = pageKey.getState(this.editor)!.layout
    const cur = current(this.editor)
    if (cur) { this.type = cur.type; this.elementIndex = cur.index }
    this.canUndo = undoDepth(this.editor) > 0
    this.canRedo = redoDepth(this.editor) > 0
    if (tr.docChanged || tr.selectionSet) this.pickerOpen = false
    this.tick++
  }

  /** Auszüge neu berechnen und speichern; gebündelt, damit Tippen flüssig bleibt. */
  touch() {
    if (this.closed) return
    this.changes++
    if (this.saved !== 'fehler') this.saved = 'nein'
    clearTimeout(this.infoTimer)
    this.infoTimer = window.setTimeout(() => { this.info = breakdown(this.project(), this.layout) }, 120)
    clearTimeout(this.saveTimer)
    this.saveTimer = window.setTimeout(() => void this.save(), 500)
  }
  refresh() {
    clearTimeout(this.infoTimer)
    this.info = breakdown(this.project(), this.layout)
    this.touch()
  }

  async save(): Promise<void> {
    clearTimeout(this.saveTimer)
    // Während des Schreibens kann weitergetippt werden: Erst fertig, wenn nichts Neues dazukam.
    while (this.written !== this.changes) {
      const at = this.changes
      try { await saveProject(this.project()) } catch { this.saved = 'fehler'; return }
      this.written = Math.max(this.written, at)
    }
    this.saved = 'ja'
  }

  project(): Project {
    return {
      id: this.id, title: this.title, author: this.author, contact: this.contact, draft: this.draft, lang: this.lang, format: this.format,
      sceneNumbers: this.sceneNumbers, elements: this.elements, shots: $state.snapshot(this.shots), scenes: $state.snapshot(this.scenes),
      cast: $state.snapshot(this.cast), ...(this.sample && { sample: true }), ...(this.extra && { extra: this.extra }), updatedAt: Date.now(),
    }
  }

  applyOptions(paged = this.paged) {
    this.paged = paged
    this.dispatch(this.editor.tr.setMeta(pageKey, this.options()))
  }

  setElementType(type: ElementType) { setType(type)(this.editor, this.dispatch); this.view?.focus() }
  undo() { undo(this.editor, this.dispatch); this.view?.focus() }
  redo() { redo(this.editor, this.dispatch); this.view?.focus() }

  get sceneIndex(): number {
    const list = this.info.scenes
    for (let i = list.length - 1; i >= 0; i--) if (list[i]!.from <= this.elementIndex) return i
    return list.length ? 0 : -1
  }
  get scene(): SceneInfo | undefined { return this.info.scenes[this.sceneIndex] }

  goTo(elementIndex: number, focus = true) {
    let pos = 0
    for (let i = 0; i < elementIndex && i < this.editor.doc.childCount; i++) pos += this.editor.doc.child(i).nodeSize
    const node = this.editor.doc.maybeChild(elementIndex)
    if (!node) return
    this.dispatch(this.editor.tr.setSelection(TextSelection.create(this.editor.doc, pos + 1 + node.content.size)))
    const dom = this.view?.nodeDOM(pos)
    if (dom instanceof HTMLElement) dom.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    if (focus) this.view?.focus()
  }

  moveScene(from: number, to: number) {
    const tr = moveScene(this.editor, from, to)
    if (tr) this.dispatch(tr)
    this.refresh()
  }

  /** Szene, in der es ohne neue Überschrift weitergehen kann */
  get joinable(): SceneInfo | undefined {
    const s = this.scene
    return s && textOf(this.elements[s.from]!).trim() ? s : undefined
  }

  private followJoined() {
    if (!this.joined.length) return
    const here = new Set(this.elements.map((e) => e.id))
    for (const j of this.joined) {
      const live = j.elements.some((id) => here.has(id))
      if (live === j.live) continue
      j.live = live
      const own = new Set(j.shots.map((s) => s.id))
      const list = this.shots[j.scene] ?? []
      const meta = this.meta(j.scene)
      if (live) this.shots[j.scene] = [...list, ...j.shots]
      else { j.shots = $state.snapshot(list.filter((s) => own.has(s.id))) as Shot[]; this.shots[j.scene] = list.filter((s) => !own.has(s.id)) }
      for (const k of ['props', 'extras', 'silent'] as const) meta[k] = live ? [...new Set([...meta[k], ...j.needs[k]])] : meta[k].filter((x) => !j.needs[k].includes(x))
    }
  }

  /**
   * Fertige Szenen hinter der aktuellen einsetzen, in einem Schritt rücknehmbar.
   * Ohne genannten Ort (`join`) geht die erste in der aktuellen Szene weiter.
   */
  insertScenes(drafts: SceneDraft[], join = false) {
    this.info = breakdown(this.project(), this.layout)
    const at = this.scene ? this.scene.to : this.elements.length
    const cur = join ? this.joinable : undefined
    const elements = drafts.flatMap((d, i) => (i === 0 && cur ? d.elements.slice(1) : d.elements))
    drafts.forEach((d, i) => {
      const id = i === 0 && cur ? cur.id : d.elements[0]!.id
      if (i === 0 && cur) {
        const old = this.meta(id)
        const gain = (a: string[], b: string[]) => b.filter((x) => !a.some((y) => y.toLowerCase() === x.toLowerCase()))
        const needs = { props: gain(old.props, d.meta.props), extras: gain(old.extras, d.meta.extras), silent: gain(old.silent, d.meta.silent) }
        this.scenes[id] = { ...old, props: [...old.props, ...needs.props], extras: [...old.extras, ...needs.extras], silent: [...old.silent, ...needs.silent] }
        this.joined.push({ scene: id, elements: d.elements.slice(1).map((e) => e.id), shots: d.shots, needs, live: true })
      } else this.scenes[id] = d.meta
      if (d.shots.length) this.shots[id] = [...(this.shots[id] ?? []), ...d.shots]
    })
    if (!elements.length) return
    this.highlight(elements)
    this.dispatch(closeHistory(insertElements(this.editor, elements, at)).setMeta(pageKey, this.options()))
    this.refresh()
    this.goTo(this.elements.findIndex((e) => e.id === elements[0]!.id), false)
  }

  replace(from: number, to: number, elements: ScriptElement[]) {
    this.highlight(elements)
    this.dispatch(closeHistory(replaceRange(this.editor, from, to, elements)).setMeta(pageKey, this.options()))
    this.refresh()
  }

  /** Frisch eingesetzte Zeilen einmal sichtbar aufdecken */
  private highlight(elements: ScriptElement[]) {
    this.fresh = new Set(elements.map((e) => e.id))
    setTimeout(() => { this.fresh = new Set(); this.applyOptions() }, 2600)
  }

  meta(sceneId: string): SceneMeta {
    return (this.scenes[sceneId] ??= emptyMeta())
  }

  look(name: string): Look {
    const own = this.cast[name.toUpperCase()]
    const base = lookOf(name)
    return { hair: own?.hair ?? base.hair, tone: own?.tone ?? base.tone }
  }
  get looks(): Record<string, Look> {
    return Object.fromEntries(Object.keys(this.cast).map((n) => [n, this.look(n)]))
  }

  text(id: string): string {
    const e = this.elements.find((x) => x.id === id)
    return e ? textOf(e) : ''
  }

  destroy() {
    void this.save()
    this.closed = true
    clearTimeout(this.saveTimer)
    clearTimeout(this.infoTimer)
    this.view?.destroy()
    this.view = null
  }
}
