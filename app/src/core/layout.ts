import { CONTD, FORMATS, MORE, type FormatSpec } from './format'
import { NON_PRINTING, UPPERCASE, textOf, type ElementType, type FormatId, type Lang, type ScriptElement } from './types'
import { cells, sentenceEnds, wrap, type WrapLine } from './wrap'

export interface PlacedLine {
  page: number
  row: number
  kind: 'text' | 'more' | 'contd'
  /** Index im Elemente-Array */
  el: number
  start: number
  end: number
}

export interface PageBreak {
  /** Nummer der neuen Seite (ab 1) */
  page: number
  el: number
  /** 0 = vor dem Element, sonst Zeichenposition darin */
  offset: number
  /** Freie Textzeilen auf der alten Seite; (MEHR) steht in der ersten davon oder in der Reservezeile */
  rowsLeft: number
  more: boolean
  /** Name in der Fortsetzungszeile */
  contd: string | null
}

export interface ElementBox { page: number; row: number; endPage: number; endRow: number }

export interface Layout {
  format: FormatSpec
  pages: number
  lines: PlacedLine[]
  breaks: PageBreak[]
  /** null bei nicht druckbaren Elementen */
  boxes: (ElementBox | null)[]
  /** Belegte Zeilen auf der letzten Seite */
  lastRow: number
}

export interface LayoutElement { type: ElementType; text: string; breakBefore?: boolean }

export const printText = (type: ElementType, text: string): string => (UPPERCASE.has(type) ? text.toUpperCase() : text)

interface Item { el: number; type: ElementType; text: string; lines: WrapLine[]; before: number; base: number; width: number }

const wrapCache = new Map<string, WrapLine[]>()
function wrapCached(text: string, width: number): WrapLine[] {
  const key = width + '|' + text
  let hit = wrapCache.get(key)
  if (!hit) {
    if (wrapCache.size > 20000) wrapCache.clear()
    hit = wrap(text, width)
    wrapCache.set(key, hit)
  }
  return hit
}

export function layoutScript(source: LayoutElement[], formatId: FormatId): Layout {
  const format = FORMATS[formatId]
  const L = format.rows
  const lines: PlacedLine[] = []
  const breaks: PageBreak[] = []
  const boxes: (ElementBox | null)[] = source.map(() => null)
  let page = 1
  let r = 0

  const items: Item[] = []
  /** Seitenumbruch vor einer Notiz gilt für das nächste gedruckte Element. */
  const forced = new Set<number>()
  let pending = false
  source.forEach((e, el) => {
    pending ||= !!e.breakBefore
    if (NON_PRINTING.has(e.type)) return
    if (pending) { forced.add(el); pending = false }
    const spec = format.blocks[e.type]
    const text = printText(e.type, e.text)
    items.push({ el, type: e.type, text, lines: wrapCached(text, spec.width), before: spec.before, base: 0, width: spec.width })
  })

  /** Überschriften, die gerade als Letztes auf der Seite stehen */
  let tail: { item: Item; from: number; row: number }[] = []
  /** Oben auf der Seite, höchstens mit Überschriften darüber: Ausweichen auf die nächste Seite hilft nicht. */
  const atTop = () => r === 0 || tail[0]?.row === 0

  const breakPage = (el: number, offset: number, more = false, contd: string | null = null) => {
    let moved: Item[] = []
    if (offset === 0 && !more && tail.length && tail[0]!.row > 0) {
      // Überschrift nie allein am Seitenende: mit auf die neue Seite nehmen.
      lines.length = tail[0]!.from
      r = tail[0]!.row
      moved = tail.map((t) => t.item)
      moved.forEach((m) => { boxes[m.el] = null })
      el = moved[0]!.el
    }
    tail = []
    if (more) lines.push({ page, row: r, kind: 'more', el, start: 0, end: 0 })
    breaks.push({ page: page + 1, el, offset, rowsLeft: L - r, more, contd })
    page++
    r = 0
    if (contd !== null) {
      lines.push({ page, row: 0, kind: 'contd', el, start: 0, end: 0 })
      r = 1
    }
    moved.forEach(putHeading)
  }

  const putHeading = (it: Item) => {
    const from = lines.length
    const row = r
    if (r > 0) r += it.before
    const keep = tail
    put(it)
    tail = [...keep, { item: it, from, row }]
  }

  const put = (it: Item, count = it.lines.length) => {
    tail = []
    for (let i = 0; i < count; i++) {
      const l = it.lines[i]!
      lines.push({ page, row: r, kind: 'text', el: it.el, start: it.base + l.start, end: it.base + l.end })
      const box = boxes[it.el]
      if (box) { box.endPage = page; box.endRow = r } else boxes[it.el] = { page, row: r, endPage: page, endRow: r }
      r++
    }
  }

  /** Rest eines Elements ab Zeichenposition `offset` neu umbrechen. */
  const rest = (it: Item, offset: number): Item => {
    const text = it.text.slice(offset)
    return { ...it, text, base: it.base + offset, before: 0, lines: wrapCached(text, it.width) }
  }

  /**
   * Beste Trennstelle, die höchstens `avail` Zeilen braucht: zuerst Satzende,
   * bei `loose` auch Zeilengrenze. Mindestens zwei Zeilen auf jeder Seite.
   */
  const splitPoint = (it: Item, avail: number, loose: boolean): { offset: number; count: number; head: Item } | null => {
    if (avail < 2) return null
    // Der Umbruch ist gierig: Der Anfang bricht genauso um wie im ganzen Text.
    const limit = it.lines[Math.min(avail, it.lines.length) - 1]!.end
    const ends = sentenceEnds(it.text)
    let k = it.lines.length - 1
    for (let i = ends.length - 1; i >= 0; i--) {
      const offset = ends[i]!
      if (offset > limit) continue
      while (it.lines[k]!.start >= offset) k--
      if (k < 1) break
      const tailText = it.text.slice(offset, offset + it.width * 2 + 2)
      if (!tailText.includes('\n') && cells(tailText.trimEnd()) <= it.width) continue
      const lines = [...it.lines.slice(0, k), { start: it.lines[k]!.start, end: offset }]
      return { offset, count: k + 1, head: { ...it, lines } }
    }
    if (loose) {
      const count = Math.min(avail, it.lines.length - 2)
      if (count >= 2) return { offset: it.lines[count]!.start, count, head: { ...it, lines: it.lines.slice(0, count) } }
    }
    return null
  }

  const placeDialogue = (cue: Item | null, body: Item[]) => {
    let queue = body
    let gap = cue ? cue.before : 0
    let pendingCue = cue
    // Jeder Durchlauf setzt den Rest vollständig oder bricht genau einmal um.
    for (;;) {
      const lead = pendingCue ? pendingCue.lines.length + (r > 0 ? gap : 0) : 0
      const total = lead + queue.reduce((n, q) => n + q.lines.length, 0)
      if (r + total <= L) {
        if (pendingCue) { if (r > 0) r += gap; put(pendingCue) }
        queue.forEach((q) => put(q))
        return
      }
      // (MEHR) darf in die Reservezeile unter dem Satzspiegel.
      const room = L - r - lead
      const fresh = atTop() || (pendingCue === null && r === 1)
      let used = 0
      let best: { index: number; split: ReturnType<typeof splitPoint> } | null = null
      for (let i = 0; i < queue.length; i++) {
        const q = queue[i]!
        if (q.type === 'parenthetical' && used >= 2 && used <= room) best = { index: i, split: null }
        if (q.type === 'dialogue') {
          const s = splitPoint(q, room - used, fresh)
          if (s) best = { index: i, split: s }
        }
        used += q.lines.length
        if (used > room) break
      }
      if (!best) {
        if (fresh) {
          // Passt auf keine Seite und lässt sich nicht trennen: Zeile für Zeile setzen.
          if (pendingCue) { if (r > 0) r += gap; put(pendingCue); pendingCue = null }
          for (const q of queue) {
            for (const l of q.lines) {
              if (r >= L) breakPage(q.el, q.base + l.start)
              put({ ...q, lines: [l] })
            }
          }
          return
        }
        breakPage((pendingCue ?? queue[0]!).el, pendingCue ? 0 : queue[0]!.base)
        continue
      }
      if (pendingCue) { if (r > 0) r += gap; put(pendingCue) }
      for (let i = 0; i < best.index; i++) put(queue[i]!)
      const at = queue[best.index]!
      const name = cue ? cue.text : ''
      if (best.split) {
        put(best.split.head, best.split.count)
        breakPage(at.el, at.base + best.split.offset, true, name)
        queue = [rest(at, best.split.offset), ...queue.slice(best.index + 1)]
      } else {
        breakPage(at.el, 0, true, name)
        queue = queue.slice(best.index)
      }
      pendingCue = null
      gap = 0
    }
  }

  let i = 0
  while (i < items.length) {
    const it = items[i]!
    if (forced.has(it.el) && r > 0) breakPage(it.el, 0)

    if (it.type === 'character') {
      const body: Item[] = []
      let j = i + 1
      while (j < items.length && (items[j]!.type === 'dialogue' || items[j]!.type === 'parenthetical')) body.push(items[j++]!)
      placeDialogue(it, body)
      i = j
      continue
    }

    if (it.type === 'scene' || it.type === 'shot') {
      if (r > 0 && r + it.before + it.lines.length > L) breakPage(it.el, 0)
      putHeading(it)
      i++
      continue
    }

    let cur = it
    let gap = it.before
    for (;;) {
      const lead = r > 0 ? gap : 0
      if (r + lead + cur.lines.length <= L) { r += lead; put(cur); break }
      const s = splitPoint(cur, L - r - lead, true)
      if (s) {
        r += lead
        put(s.head, s.count)
        breakPage(cur.el, cur.base + s.offset)
        cur = rest(cur, s.offset)
        gap = 0
      } else breakPage(cur.el, cur.base)
    }
    i++
  }

  return { format, pages: page, lines, breaks, boxes, lastRow: r }
}

export const toLayoutElements = (els: ScriptElement[]): LayoutElement[] =>
  els.map((e) => ({ type: e.type, text: textOf(e), breakBefore: e.breakBefore }))

/** Länge in Seitenachteln, mindestens eins. */
export function eighths(fromPage: number, fromRow: number, toPage: number, toRow: number, rows: number): number {
  const len = (toPage - fromPage) * rows + (toRow - fromRow)
  return Math.max(1, Math.round((len / rows) * 8))
}

/** 11 → „1 3/8“; Brüche werden wie am Set nicht gekürzt. */
export function formatEighths(n: number): string {
  const whole = Math.floor(n / 8)
  const part = n % 8
  if (!part) return String(whole)
  return (whole ? whole + ' ' : '') + part + '/8'
}

export const moreText = (lang: Lang) => MORE[lang]
export const contdText = (name: string, lang: Lang) => {
  const base = name.replace(/\s*\((?:FORTS\.?|CONT[’']?D|CONT\.)\)\s*$/i, '')
  return `${base} ${CONTD[lang]}`
}
