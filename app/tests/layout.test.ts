import { describe, expect, it } from 'vitest'
import { FORMATS } from '../src/core/format'
import { formatEighths, layoutScript, printText, toLayoutElements, type LayoutElement } from '../src/core/layout'
import { sampleProject } from '../src/core/sample'
import { NON_PRINTING, type FormatId } from '../src/core/types'

/** Sammelt Verstöße gegen die Regeln, die für jedes Skript gelten müssen. */
function checkLayout(els: LayoutElement[], format: FormatId) {
  const lay = layoutScript(els, format)
  const { rows, blocks } = FORMATS[format]
  const bad: string[] = []
  const src = els.map((e) => printText(e.type, e.text))
  const got = els.map(() => '')
  const lastOnPage = new Map<number, { row: number; el: number; kind: string }>()
  let prev = -1
  let more = 0
  let contd = 0
  for (const l of lay.lines) {
    if (l.row >= rows + (l.kind === 'more' ? 1 : 0)) bad.push(`Zeile ${l.row} unter dem Satzspiegel`)
    const abs = l.page * 1000 + l.row
    if (abs <= prev) bad.push('Zeilen überlappen')
    prev = abs
    if (l.kind === 'more') { more++; continue }
    if (l.kind === 'contd') contd++
    else {
      const t = src[l.el]!.slice(l.start, l.end)
      got[l.el] += t
      if (t.trimEnd().length > blocks[els[l.el]!.type].width) bad.push('Zeile zu breit: ' + t)
    }
    lastOnPage.set(l.page, l)
  }
  els.forEach((e, i) => { if (got[i] !== (NON_PRINTING.has(e.type) ? '' : src[i])) bad.push(`Text von Element ${i} unvollständig`) })
  for (const b of lay.breaks) {
    const end = lastOnPage.get(b.page - 1)!
    if (end.kind === 'text' && ['scene', 'shot', 'character'].includes(els[end.el]!.type)) bad.push(`${els[end.el]!.type} verwaist auf Seite ${b.page - 1}`)
    if (end.row + 1 + b.rowsLeft !== rows) bad.push('rowsLeft falsch')
  }
  if (more !== contd) bad.push('(MEHR) ohne Fortsetzung')
  expect(bad).toEqual([])
  return lay
}

describe('Seitenumbruch', () => {
  it.each([7, 1234])('hält die Regeln für je 200 zufällige Skripte ein (Startwert %i)', (start) => {
    let seed = start
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const vocab = 'Der Bus hält an. Dann Stille! Oskar wartet auf die S-Bahn – wie immer. Warum? Niemand weiß es, auch Donaudampfschifffahrtsgesellschaft nicht.'.split(' ')
    const text = (n: number) => Array.from({ length: 1 + rnd(n) }, () => vocab[rnd(vocab.length)]).join(' ')
    for (let run = 0; run < 200; run++) {
      const els: LayoutElement[] = []
      const n = 5 + rnd(60)
      while (els.length < n) {
        const k = rnd(10)
        if (k === 0) els.push({ type: 'scene', text: 'Innen. ' + text(12) })
        else if (k < 5) els.push({ type: 'action', text: text(run % 9 === 0 ? 900 : 70), breakBefore: rnd(40) === 0 })
        else if (k < 9) {
          els.push({ type: 'character', text: 'Oskar' })
          if (rnd(3) === 0) els.push({ type: 'parenthetical', text: '(leise)' })
          els.push({ type: 'dialogue', text: text(run % 7 === 0 ? 700 : 90) })
          if (rnd(4) === 0) els.push({ type: 'parenthetical', text: '(lauter)' }, { type: 'dialogue', text: text(60) })
        } else els.push({ type: rnd(2) ? 'transition' : 'note', text: 'Schnitt auf:' })
      }
      checkLayout(els, run % 2 ? 'letter' : 'a4')
    }
  })
  it('füllt eine Seite mit genau 54 Zeilen', () => {
    const els = Array.from({ length: 27 }, () => ({ type: 'action' as const, text: 'Zeile.' }))
    expect(layoutScript(els, 'letter').pages).toBe(1) // 27 Absätze + 26 Leerzeilen = 53 Zeilen
    expect(layoutScript([...els, els[0]!], 'letter').pages).toBe(2)
  })
  it('trennt Dialog am Satzende mit (MEHR) und Fortsetzung', () => {
    const els: LayoutElement[] = [
      ...Array.from({ length: 25 }, () => ({ type: 'action' as const, text: 'Zeile.' })),
      { type: 'character', text: 'Oskar' },
      { type: 'dialogue', text: 'Das ist ein Satz, der zwei Zeilen lang ist. Und das ist noch einer, der auch zwei braucht. Der dritte Satz braucht ebenfalls genau so viel Platz.' },
    ]
    const lay = checkLayout(els, 'letter')
    const b = lay.breaks[0]!
    expect(b.more).toBe(true)
    expect(b.contd).toBe('OSKAR')
    expect(els[26]!.text.slice(b.offset)).toMatch(/^(Und|Der)/)
  })
  it('bricht US Letter und DIN A4 an denselben Stellen um', () => {
    const els = toLayoutElements([...sampleProject().elements, ...sampleProject().elements, ...sampleProject().elements])
    expect(layoutScript(els, 'a4').breaks).toEqual(layoutScript(els, 'letter').breaks)
  })
  it('rechnet Achtel wie am Set', () => {
    expect([1, 8, 11, 16].map(formatEighths)).toEqual(['1/8', '1', '1 3/8', '2'])
  })
})

