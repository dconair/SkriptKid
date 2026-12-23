import { describe, expect, it } from 'vitest'
import { breakdown, breakdownCsv, sceneRanges } from '../src/core/breakdown'
import { cueExtension, cueName, cueNames } from '../src/core/character'
import { parseFdx, toFdx } from '../src/core/fdx'
import { parseFountain, parseInline, serializeInline, toFountain } from '../src/core/fountain'
import { formatHeading, looksLikeHeading, parseHeading, stripTone } from '../src/core/heading'
import { layoutScript, toLayoutElements } from '../src/core/layout'
import { sampleProject } from '../src/core/sample'
import { textOf } from '../src/core/types'
import { sentenceEnds, wrap } from '../src/core/wrap'

describe('Szenenüberschrift', () => {
  it.each([
    ['INT. KÜCHE - NACHT', 'INT', 'KÜCHE', '', 'NACHT', 'nacht'],
    ['INNEN. WOHNUNG ANNA – KÜCHE – TAG', 'INT', 'WOHNUNG ANNA', 'KÜCHE', 'TAG', 'tag'],
    ['AUSSEN. S-BAHN-GLEIS - MORGEN', 'EXT', 'S-BAHN-GLEIS', '', 'MORGEN', 'morgen'],
    ['SITZUNGSSAAL - INNEN/TAG', 'INT', 'SITZUNGSSAAL', '', 'TAG', 'tag'],
    ['INNEN/AUSSEN. AUTO – ABEND', 'INT/EXT', 'AUTO', '', 'ABEND', 'abend'],
    ['INNEN / NACHT KÜCHE', 'INT', 'KÜCHE', '', 'NACHT', 'nacht'],
    ['EXT. STREET - LATER', 'EXT', 'STREET', '', 'LATER', ''],
    ['INNENHOF', '', 'INNENHOF', '', '', ''],
  ])('%s', (raw, place, location, sub, time, dayPart) => {
    expect(parseHeading(raw)).toEqual({ place, location, sub, time, dayPart })
  })
  it('erkennt Überschriften beim Tippen, aber keine Wörter wie „Innenhof“', () => {
    expect(looksLikeHeading('INT. ')).toBe(true)
    expect(looksLikeHeading('innen. küche')).toBe(true)
    expect(looksLikeHeading('Innenhof der Schule.')).toBe(false)
    expect(looksLikeHeading('Interessant.')).toBe(false)
  })
  it('schreibt deutsch und englisch', () => {
    const h = { place: 'EXT' as const, location: 'Straße', time: 'Nacht' }
    expect(formatHeading(h, 'de')).toBe('AUSSEN. STRASSE – NACHT')
    expect(formatHeading(h, 'en')).toBe('EXT. STRASSE – NACHT')
  })
  it('ordnet die vier Streifenfarben zu', () => {
    expect(['INT. A - TAG', 'EXT. A - TAG', 'INT. A - NACHT', 'EXT. A - NACHT'].map((s) => stripTone(parseHeading(s))))
      .toEqual(['innen-tag', 'aussen-tag', 'innen-nacht', 'aussen-nacht'])
  })
})

describe('Figurennamen', () => {
  it('trennt Name und Zusatz', () => {
    expect(cueName('Anna (OFF) (FORTS.)')).toBe('ANNA')
    expect(cueExtension('Anna (OFF)')).toBe('(OFF)')
    expect(cueNames('ANNA UND BEN')).toEqual(['ANNA', 'BEN'])
    expect(cueNames('GUNDULA')).toEqual(['GUNDULA'])
  })
})

describe('Zeilenumbruch', () => {
  it('bricht an Leerzeichen, lange Wörter hart', () => {
    expect(wrap('aaa bbb ccc', 7).map((l) => [l.start, l.end])).toEqual([[0, 8], [8, 11]])
    expect(wrap('abcdefghij', 4)).toHaveLength(3)
    expect(wrap('', 10)).toEqual([{ start: 0, end: 0 }])
  })
  it('deckt den Text lückenlos ab', () => {
    const t = 'Einunddreißig Jahre lang – immer dieselbe S-Bahn-Strecke,\nimmer derselbe Tee.  Ende.'
    for (let w = 5; w < 40; w++) {
      const ls = wrap(t, w)
      expect(ls.map((l) => t.slice(l.start, l.end)).join('')).toBe(t)
      ls.forEach((l) => expect(t.slice(l.start, l.end).trimEnd().length).toBeLessThanOrEqual(w))
    }
  })
  it('findet Satzenden, nicht Abkürzungen', () => {
    const t = 'Dr. Weber kommt um 9. Mai an. „Gut.“ Sie geht. z. B. so'
    expect(sentenceEnds(t).map((e) => t.slice(e, e + 4))).toEqual(['„Gut', 'Sie '])
  })
})

describe('Fountain', () => {
  it('liest und schreibt Auszeichnungen', () => {
    expect(parseInline('ein *kleiner* **Test** mit \\*Stern')).toEqual([
      { text: 'ein ' }, { text: 'kleiner', i: true }, { text: ' ' }, { text: 'Test', b: true }, { text: ' mit *Stern' }])
    for (const s of ['a *b* c', '**fett** und _unter_', '***beides***', '5 \\* 3 = 15']) expect(serializeInline(parseInline(s))).toBe(s)
    expect(parseInline('2 * 3 * 4')).toEqual([{ text: '2 * 3 * 4' }])
  })
  it('erkennt alle Elemente', () => {
    const src = `Title: Test
Author: A
    B

INT. HAUS - TAG #12A#

Action mit [[Notiz]] darin.

ANNA (O.S.)
(flüstert)
Hallo.
  
Noch da?

BEN ^
Ja.

@McCLANE
Yippee.

CUT TO:

> SCHWARZ

> ENDE <

===

.INNEN. FLUR – NACHT

!LAUT IST ES HIER

# Akt 2

= Kurz gesagt

/* weg
damit */
`
    const p = parseFountain(src)
    expect(p.author).toBe('A\nB')
    expect(p.elements.map((e) => e.type)).toEqual(['scene', 'action', 'note', 'character', 'parenthetical', 'dialogue', 'character', 'dialogue', 'character', 'dialogue', 'transition', 'transition', 'centered', 'scene', 'action', 'section', 'synopsis', 'note'])
    expect(p.elements[0]!.sceneNumber).toBe('12A')
    expect(textOf(p.elements[5]!)).toBe('Hallo.\n\nNoch da?')
    expect(p.elements[6]!.dual).toBe(true)
    expect(p.elements[13]!.breakBefore).toBe(true)
    const again = parseFountain(toFountain(p.elements, p))
    const shape = (x: typeof p) => x.elements.map((e) => [e.type, ['scene', 'character', 'transition'].includes(e.type) ? textOf(e).toUpperCase() : textOf(e), e.dual, e.sceneNumber, e.breakBefore])
    expect(shape(again)).toEqual(shape(p))
  })
  it('übersteht das Beispielskript verlustfrei', () => {
    const p = sampleProject()
    const again = parseFountain(toFountain(p.elements, p))
    expect(again.title).toBe('Linie 9')
    expect(again.elements.map((e) => [e.type, textOf(e)])).toEqual(p.elements.map((e) => [e.type, textOf(e)]))
  })
})

describe('Final Draft', () => {
  it('Export und Import ergeben dasselbe Skript', () => {
    const p = parseFountain('INT. HAUS & HOF - TAG #3#\n\nEr sagt "nein" <leise>.\n\nANNA\nHallo *du*.\n\nBEN ^\nHi.\n\n> MITTE <\n')
    const xml = toFdx(p.elements, { title: 'A & B' })
    const again = parseFdx(xml)
    expect(again.title).toBe('A & B')
    const shape = (x: typeof p) => x.elements.map((e) => [e.type, e.runs, e.dual, e.sceneNumber])
    expect(shape(again)).toEqual(shape(p))
  })
  it('meldet fremde Dateien verständlich', () => {
    expect(() => parseFdx('<html></html>')).toThrow(/Final-Draft/)
  })
})

describe('Auszüge', () => {
  const p = sampleProject()
  const b = breakdown(p)
  it('listet Orte, Personen und Requisiten', () => {
    expect(b.scenes).toHaveLength(6)
    expect(b.locations.map((l) => l.name).sort()).toEqual(['DEICHSTRASSE', 'HALTESTELLE AM DEICH', 'LEITSTELLE', 'LINIENBUS'])
    expect(b.cast.map((c) => c.name).sort()).toEqual(['JUNA', 'OSKAR', 'TAREK'])
    expect(b.scenes[4]!.silent.sort()).toEqual(['OSKAR', 'TAREK'])
    expect(b.props.find((x) => x.name === 'Thermoskanne')!.scenes).toEqual(['1', '4'])
  })
  it('Achtel summieren sich zur Skriptlänge', () => {
    expect(Math.abs(b.eighths / 8 - (b.pages - 1 + layoutScript(toLayoutElements(p.elements), 'a4').lastRow / 54))).toBeLessThan(0.5)
  })
  it('CSV ist gegen Formeln abgesichert', () => {
    p.scenes[p.elements[sceneRanges(p.elements)[0]!.from]!.id]!.props = ['=HYPERLINK("x")']
    expect(breakdownCsv(breakdown(p))).toContain(`"'=HYPERLINK(""x"")"`)
  })
  it('jedes Beispielbild zeigt auf vorhandene Elemente', () => {
    const ids = new Set(p.elements.map((e) => e.id))
    for (const [scene, shots] of Object.entries(sampleProject().shots)) { expect(scene).toBeTruthy(); expect(shots.length).toBeGreaterThan(0) }
    for (const shots of Object.values(p.shots)) for (const s of shots) s.covers.forEach((c) => expect(ids.has(c)).toBe(true))
  })
})
