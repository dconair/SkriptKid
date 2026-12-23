import { describe, expect, it } from 'vitest'
import { looksLikeHeading } from '../src/core/heading'
import { layoutScript, toLayoutElements } from '../src/core/layout'
import { exportFdx, exportFountain, importFile, newProject } from '../src/core/project'
import { parseFountain, toFountain } from '../src/core/fountain'
import { el, textOf, type ScriptElement } from '../src/core/types'

const shape = (els: ScriptElement[]) => els.map((e) => [e.type, textOf(e)])

describe('Fehler aus der ersten Prüfung', () => {
  it('verschluckt keine Zeile mit Doppelpunkt am Anfang', () => {
    expect(shape(importFile('x', 'FADE IN:\n\nINT. HOUSE - DAY\n\nRain.').elements)[0]).toEqual(['action', 'FADE IN:'])
    expect(shape(parseFountain('Oskar: Wo warst du?\nTarek: Im Bus.', true).elements)).toEqual([['action', 'Oskar: Wo warst du?\nTarek: Im Bus.']])
    expect(parseFountain('Title: nur Text', true).title).toBe('')
  })
  it('Notizen im Dialogblock überstehen den Rundlauf', () => {
    const els = [el('scene', 'INNEN. X – TAG'), el('character', 'ANNA'), el('note', 'lauter?'), el('parenthetical', '(leise)'), el('note', 'oder doch nicht'), el('dialogue', 'Hallo.'), el('note', 'danach'), el('action', 'Stille.')]
    expect(shape(parseFountain(toFountain(els)).elements)).toEqual(shape(els))
  })
  it('Titelblatt bleibt vollständig', () => {
    const src = 'Title:\n    _**BRICK & STEEL**_\n    _**FULL RETIRED**_\nCredit: Written by\nAuthor: Stu Maschwitz\nSource: Story by KTM\nDraft date: 1/20/2012\nContact:\n    Next Level\n    1588 Mission Dr.\n\nEXT. BRICK\'S PATIO - DAY\n\nA sun.'
    const p = importFile('x', src)
    expect(p.title).toBe('BRICK & STEEL\nFULL RETIRED')
    expect(exportFountain(p)).toContain('Credit: Written by')
    expect(exportFountain(p)).toContain('Source: Story by KTM')
    const back = importFile('x', exportFdx(newProject({ title: 'T', author: '', draft: '2. Fassung', contact: 'a@b.de', elements: p.elements })))
    expect([back.title, back.author, back.draft, back.contact]).toEqual(['T', '', '2. Fassung', 'a@b.de'])
    const named = importFile('x', exportFdx(newProject({ title: 'T', author: 'Lea', elements: p.elements })))
    expect(named.author).toBe('Lea')
  })
  it('hält gewöhnliche Sätze nicht für Szenen', () => {
    for (const s of ['Außen heult der Wind.', 'Innen brennt noch Licht.', 'Innenhof.', 'aussen herum ']) expect(looksLikeHeading(s), s).toBe(false)
    for (const s of ['AUSSEN HOF', 'innen. küche', 'INNEN / NACHT KÜCHE', 'Innen/Außen. Auto', 'INT HAUS', 'ext. hof']) expect(looksLikeHeading(s), s).toBe(true)
  })
  it('Seitenumbruch vor einem Abschnitt und Abschnittstiefe bleiben', () => {
    const src = 'Eins.\n\n===\n\n## Akt 2\n\nZwei.\n'
    const p = parseFountain(src)
    expect(layoutScript(toLayoutElements(p.elements), 'a4').pages).toBe(2)
    expect(toFountain(p.elements)).toContain('## Akt 2')
  })
})
