import { describe, expect, it } from 'vitest'
import { looksLikeHeading } from '../src/core/heading'
import { layoutScript, toLayoutElements } from '../src/core/layout'
import { exportFdx, exportFountain, importFile, newProject, toProjectFile } from '../src/core/project'
import { breakdown } from '../src/core/breakdown'
import { sampleProject } from '../src/core/sample'
import { lookOf, shotSvg } from '../src/core/sketch'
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

describe('Sicherung', () => {
  it('Steuerzeichen und reservierte IDs machen nichts kaputt', () => {
    const p = importFile('x', 'INT. KITCHEN - DAY\n\nAnna walks in.\n\n\fShe sits.\u0007')
    expect(exportFdx(p)).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/)
    expect(textOf(p.elements.at(-1)!)).toBe('She sits.')
    const q = importFile('x', '{"kind":"skriptkid-projekt","project":{"elements":[{"id":"constructor","type":"scene","runs":[]},{"id":"__proto__","type":"scene","runs":[]}]}}')
    expect(() => breakdown(q)).not.toThrow()
  })
  it('übersteht den Rundlauf vollständig', () => {
    const p = sampleProject()
    const shot = Object.values(p.shots)[0]![0]!
    shot.strokes = [{ d: 'M1 1L2 2', w: 3, tone: 'marker' }]
    shot.image = 'data:image/jpeg;base64,AAAA'
    const q = importFile('x.json', toProjectFile(p))
    for (const k of ['title', 'author', 'draft', 'lang', 'format', 'sceneNumbers', 'elements', 'shots', 'scenes', 'cast'] as const) expect(JSON.parse(JSON.stringify(q[k])), k).toEqual(JSON.parse(JSON.stringify(p[k])))
  })
  it('lässt aus manipulierten Dateien nichts Gefährliches und nichts Kaputtes herein', () => {
    const evil = '"/><script>alert(1)</script>'
    const file = JSON.stringify({ kind: 'skriptkid-projekt', project: {
      title: { x: 1 }, elements: [{ id: 'a', type: 'scene', runs: [{ text: 'INNEN. X – TAG' }] }, { id: 'a', type: 'action', runs: 'nein' }, { type: 'boese' }, null],
      shots: { a: [{ size: evil, angle: 'constructor', move: 7, set: ['toString', evil], figures: [{ name: evil, x: evil, facing: evil, pose: 'constructor' }], strokes: [{ d: evil, w: evil, tone: evil }], image: `data:image/svg+xml,${evil}`, covers: 'x', caption: null }, 5], b: 'nein' },
      scenes: { a: { props: [evil, 3] } }, cast: { ANNA: { hair: 'constructor', tone: evil } },
    } })
    const p = importFile('x', file)
    expect(new Set(p.elements.map((e) => e.id)).size).toBe(p.elements.length)
    const svg = shotSvg(p.shots.a![0]!, { ANNA: { ...lookOf('ANNA'), ...p.cast.ANNA } })
    expect(svg).not.toMatch(/<script|undefined|NaN|onerror/)
    expect(p.shots.b).toEqual([])
    const twins = importFile('x', JSON.stringify({ kind: 'skriptkid-projekt', project: { elements: [{ id: 'a', type: 'scene', runs: [] }], shots: { a: [{ id: 'z' }, { id: 'z' }], b: [{ id: 'z' }] } } }))
    expect(new Set(Object.values(twins.shots).flat().map((s) => s.id)).size).toBe(3)
    expect(() => breakdown(p)).not.toThrow()
    expect(() => importFile('x', '{"kind":"skriptkid-projekt"}')).toThrow(/Sicherung/)
  })
})
