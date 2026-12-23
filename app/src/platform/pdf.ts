import type { PDFFont, PDFPage } from '@cantoo/pdf-lib'
import { FORMATS } from '../core/format'
import { cueName } from '../core/character'
import { contdText, layoutScript, moreText, toLayoutElements } from '../core/layout'
import { MOVES, SIZES, shotLetter } from '../core/shots'
import { wrap } from '../core/wrap'
import { shotSvg, type Look } from '../core/sketch'
import { speakers } from '../core/timing'
import { textOf, UPPERCASE, type Project, type Run } from '../core/types'

type Fonts = { text: PDFFont[]; has: Set<number> }
const FILES = ['Regular', 'Bold', 'Italic', 'BoldItalic']
const base = () => new URL('./fonts/', document.baseURI).href

async function load(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url)
  if (!r.ok) throw new Error('Eine Schriftdatei konnte nicht geladen werden.')
  return r.arrayBuffer()
}

export interface FontBytes { regular: ArrayBuffer; bold: ArrayBuffer; italic: ArrayBuffer; boldItalic: ArrayBuffer }
export async function browserFonts(): Promise<FontBytes> {
  const [regular, bold, italic, boldItalic] = await Promise.all(FILES.map((f) => load(`${base()}courier-prime/CourierPrime-${f}.ttf`)))
  return { regular: regular!, bold: bold!, italic: italic!, boldItalic: boldItalic! }
}

/** Drehbuch als PDF, Zeile für Zeile aus derselben Umbruch-Engine wie die Ansicht. */
export async function scriptPdf(project: Project, bytes: FontBytes): Promise<Uint8Array> {
  const [{ PDFDocument, rgb }, fontkit] = await Promise.all([import('@cantoo/pdf-lib'), import('@pdf-lib/fontkit')])
  const f = FORMATS[project.format]
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit.default as never)
  doc.setTitle(project.title)
  if (project.author) doc.setAuthor(project.author)
  doc.setCreator('SkriptKid')
  doc.setLanguage(project.lang === 'de' ? 'de-DE' : 'en-US')
  const fonts: Fonts = { text: [], has: new Set() }
  for (const b of [bytes.regular, bytes.bold, bytes.italic, bytes.boldItalic]) fonts.text.push(await doc.embedFont(b, { subset: false }))
  fonts.has = new Set(fonts.text[0]!.getCharacterSet())
  const ink = rgb(0, 0, 0)
  const CH = 7.2
  const clean = (s: string) => [...s.normalize('NFC')].map((c) => {
    if (fonts.has.has(c.codePointAt(0)!)) return c
    const plain = c.normalize('NFD')[0]!
    return fonts.has.has(plain.codePointAt(0)!) ? plain : '?'
  }).join('')
  const y = (page: PDFPage, top: number) => page.getHeight() - top - 9
  const put = (page: PDFPage, s: string, x: number, top: number, font = 0) => { if (s.trim()) page.drawText(clean(s), { x, y: y(page, top), size: 12, font: fonts.text[font]!, color: ink }) }
  const center = (page: PDFPage, s: string, row: number, font = 0) => put(page, s, (f.pageW - [...s].length * CH) / 2, f.top + row * 12, font)

  const fold = (s: string, width: number) => s.split('\n').flatMap((l) => wrap(l, width).map((w) => l.slice(w.start, w.end).trim()))
  const cover = doc.addPage([f.pageW, f.pageH])
  let row = 17
  for (const l of fold(project.title.toUpperCase(), 44)) center(cover, l, row++, 1)
  if (project.author) { center(cover, project.lang === 'de' ? 'von' : 'by', row + 1); row += 3; for (const l of fold(project.author, 44)) center(cover, l, row++) }
  const foot = [...(project.draft ? [...fold(project.draft, f.cols), ''] : []), ...(project.contact ? fold(project.contact, f.cols) : [])]
  foot.forEach((l, i) => put(cover, l, f.left, f.top + (f.rows - foot.length + i) * 12))

  const lay = layoutScript(toLayoutElements(project.elements), project.format)
  const pages = Array.from({ length: lay.pages }, () => doc.addPage([f.pageW, f.pageH]))
  pages.forEach((p, i) => { if (i) { const s = `${i + 1}.`; put(p, s, f.left + (f.cols - s.length) * CH, f.numberTop) } })
  const numbers = new Map<number, string>()
  let n = 0
  project.elements.forEach((e, i) => { if (e.type === 'scene') { n++; numbers.set(i, e.sceneNumber ?? String(n)) } })

  for (const l of lay.lines) {
    const page = pages[l.page - 1]!
    const e = project.elements[l.el]!
    const top = f.top + l.row * 12
    const cue = f.left + f.blocks.character.indent * CH
    if (l.kind === 'more') { put(page, moreText(project.lang), cue, top); continue }
    if (l.kind === 'contd') { const b = lay.breaks.find((x) => x.page === l.page)!; put(page, contdText(cueName(b.contd ?? ''), project.lang), cue, top); continue }
    const spec = f.blocks[e.type]
    const upper = UPPERCASE.has(e.type)
    const full = upper ? textOf(e).toUpperCase() : textOf(e)
    const line = full.slice(l.start, l.end).replace(/\s+$/, '')
    const len = [...line].length
    let x = f.left + spec.indent * CH
    if (spec.align === 'right') x += (spec.width - len) * CH
    if (spec.align === 'center') x += ((spec.width - len) / 2) * CH
    // Läufe mit eigener Auszeichnung einzeln setzen, Raster bleibt erhalten
    let at = 0
    for (const r of e.runs as Run[]) {
      const t = upper ? r.text.toUpperCase() : r.text
      const from = Math.max(l.start, at), to = Math.min(l.start + line.length, at + t.length)
      at += t.length
      if (to <= from) continue
      const part = full.slice(from, to)
      const px = x + [...full.slice(l.start, from)].length * CH
      const bold = r.b || e.type === 'scene'
      put(page, part, px, top, (bold ? 1 : 0) + (r.i ? 2 : 0))
      if (r.u) page.drawLine({ start: { x: px, y: y(page, top) - 2 }, end: { x: px + [...part].length * CH, y: y(page, top) - 2 }, thickness: 0.7, color: ink })
    }
    if (e.type === 'scene' && l.start === 0 && project.sceneNumbers) {
      const s = numbers.get(l.el)!
      put(page, s, f.numberLeft - [...s].length * CH, top, 1)
      put(page, s, f.numberRight, top, 1)
    }
  }
  return doc.save()
}

async function rasterize(svg: string, w: number, h: number): Promise<Uint8Array> {
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', `<svg width="${w}" height="${h}" `))
  await img.decode()
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h)
  g.drawImage(img, 0, 0, w, h)
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.86))
  if (!blob) throw new Error('Ein Bild konnte nicht gerendert werden.')
  return new Uint8Array(await blob.arrayBuffer())
}

/** Storyboard als PDF: A4 quer, sechs Bilder pro Seite mit Einstellung, Beschreibung und Dialog */
export async function boardPdf(project: Project, looks: Record<string, Look>, scenes: { id: string; number: string; title: string }[], bytes: FontBytes, step: (done: number, all: number) => void): Promise<Uint8Array> {
  const [{ PDFDocument, rgb }, fontkit] = await Promise.all([import('@cantoo/pdf-lib'), import('@pdf-lib/fontkit')])
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit.default as never)
  doc.setTitle(`${project.title}, Storyboard`)
  const regular = await doc.embedFont(bytes.regular, { subset: false }), bold = await doc.embedFont(bytes.bold, { subset: false })
  const has = new Set(regular.getCharacterSet())
  const clean = (s: string) => [...s.normalize('NFC').replace(/\s+/g, ' ')].map((c) => (has.has(c.codePointAt(0)!) ? c : '?')).join('')
  const W = 841.89, H = 595.28, M = 34, GAP = 20
  const cw = (W - 2 * M - 2 * GAP) / 3, ih = (cw * 9) / 16
  const byId = new Map(project.elements.map((e) => [e.id, e]))
  const who = speakers(project.elements)
  const all = scenes.reduce((n, s) => n + (project.shots[s.id]?.length ?? 0), 0)
  let done = 0
  const fit = (s: string, max: number) => ([...s].length > max ? [...s].slice(0, max - 1).join('') + '…' : s)
  const lines = (s: string, max: number, count: number) => {
    const out: string[] = []
    let cur = ''
    for (const w of clean(s).split(' ')) { if (cur && cur.length + w.length + 1 > max) { out.push(cur); cur = w } else cur = cur ? `${cur} ${w}` : w }
    if (cur) out.push(cur)
    if (out.length > count) { out.length = count; out[count - 1] = fit(out[count - 1]! + ' …', max) }
    return out
  }
  for (const s of scenes) {
    const shots = project.shots[s.id] ?? []
    for (const [i, shot] of shots.entries()) {
      if (i % 6 === 0) {
        const p = doc.addPage([W, H])
        p.drawText(fit(clean(`${s.number}  ${s.title.toUpperCase()}`), 88), { x: M, y: H - M - 10, size: 12, font: bold })
        const t = fit(clean(project.title), 40)
        p.drawText(t, { x: W - M - t.length * 5.4, y: H - M - 9, size: 9, font: regular })
      }
      const page = doc.getPage(doc.getPageCount() - 1)
      const col = i % 3, r = Math.floor((i % 6) / 3)
      const x = M + col * (cw + GAP), top = H - M - 30 - r * (ih + 96)
      page.drawImage(await doc.embedJpg(await rasterize(shotSvg(shot, looks), 960, 540)), { x, y: top - ih, width: cw, height: ih })
      page.drawRectangle({ x, y: top - ih, width: cw, height: ih, borderColor: rgb(0, 0, 0), borderWidth: 0.8 })
      const size = SIZES.find((z) => z.id === shot.size)!.label, move = shot.move === 'fest' ? '' : `, ${MOVES.find((m) => m.id === shot.move)!.label}`
      page.drawText(clean(`${s.number}${shotLetter(i)}  ${size}${move}`), { x, y: top - ih - 13, size: 9, font: bold })
      const max = Math.floor(cw / 4.8)
      let ty = top - ih - 25
      for (const l of lines(shot.caption, max, 3)) { page.drawText(l, { x, y: ty, size: 8, font: regular }); ty -= 10 }
      const speech = shot.covers.map((c) => byId.get(c)).filter((e) => e?.type === 'dialogue').map((e) => `${who.get(e!.id) ?? ''}: ${textOf(e!)}`).join(' / ')
      if (speech) for (const l of lines(speech, max, 3)) { page.drawText(l, { x, y: ty, size: 8, font: regular, color: rgb(0.35, 0.35, 0.35) }); ty -= 10 }
      step(++done, all)
    }
  }
  if (!doc.getPageCount()) throw new Error('Es gibt noch keine Bilder.')
  return doc.save()
}
