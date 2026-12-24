import { describe, expect, it } from 'vitest'
import { AI_SCHEMAS, AI_TASKS, aiPrompt, readRequest, readResult } from '../../shared/ai'
import { PICTURE, picturePrompt, readPicture } from '../../shared/picture'
import { learnPeople, toTakeDraft } from '../src/core/draft'
import { Chunker, RATE, Resampler, wav } from '../src/core/listen'
import { firstPart, parseTake } from '../src/core/takes'
import { textOf, type CastEntry } from '../src/core/types'
import { castVoices, lineLang, sentences, speakable, VOICES } from '../src/core/voices'

const talk = (raw: string, known: string[] = []) => parseTake(raw, known).scenes.flatMap((s) => s.lines.map((l) => [l.type === 'dialogue' ? l.speaker : '', l.sure, l.text]))

describe('Einsprechen ohne Claude', () => {
  it('erkennt angesagte Namen, auch mit Füllwörtern und auf Englisch', () => {
    expect(talk('Juna sieht auf den Monitor. Juna sagt bist du noch da und dann Tarek antwortet leise ja klar.')).toEqual([
      ['', true, 'Juna sieht auf den Monitor.'], ['JUNA', true, 'Bist du noch da.'], ['TAREK', true, 'Ja klar.'],
    ])
    expect(parseTake('Tarek antwortet leise ja klar', []).scenes[0]!.lines[0]!.note).toBe('leise')
    expect(talk('Kate says are you open? Emre replies not yet.')).toEqual([['KATE', true, 'Are you open?'], ['EMRE', true, 'Not yet.']])
  })
  it('markiert Geratenes: Fürwörter und Absätze ohne Ansage', () => {
    expect(talk('Mira: Du bist zu spät.\nBen: Der Zug.\nDu bist mit dem Auto da.\nEr sagt dann eben das Auto.')).toEqual([
      ['MIRA', true, 'Du bist zu spät.'], ['BEN', true, 'Der Zug.'], ['MIRA', false, 'Du bist mit dem Auto da.'], ['BEN', false, 'Dann eben das Auto.'],
    ])
  })
  it('beginnt bei Überschriften neue Szenen und lässt ohne Ort das Feld leer', () => {
    const t = parseTake('Innen. Küche – Nacht\nAnna sagt hallo\nAußen. Hof – Tag\nSie wartet.', ['ANNA'])
    expect(t.scenes.map((s) => [s.heading.place, s.heading.location, s.lines.length])).toEqual([['INT', 'Küche', 1], ['EXT', 'Hof', 1]])
    expect(parseTake('Anna sagt hallo', []).scenes[0]!.heading.location).toBe('')
    expect(parseTake('  \n ', []).scenes).toEqual([])
  })
  it('nimmt bei einem Diktat in einer Zeile nur den Anfang als Überschrift', () => {
    const t = parseTake('Innen. Küche, Nacht. Anna sagt hallo. Ben sagt tschüss.', [])
    expect(t.scenes).toHaveLength(1)
    expect([t.scenes[0]!.heading.location, t.scenes[0]!.heading.time]).toEqual(['Küche', 'Nacht'])
    expect(t.scenes[0]!.lines.map((l) => [l.speaker, l.text])).toEqual([['ANNA', 'Hallo.'], ['BEN', 'Tschüss.']])
  })
  it('teilt lange Diktate am Satzende und lehnt zu lange Anfragen ab statt zu kürzen', () => {
    const long = 'Das ist ein Satz. '.repeat(1000).trim()
    const [a, b] = firstPart(long, 12000)
    expect(a.length).toBeLessThanOrEqual(12000)
    expect(a.endsWith('Satz.')).toBe(true)
    expect(`${a} ${b}`).toBe(long)
    expect(firstPart('x'.repeat(30), 10)).toEqual(['x'.repeat(10), 'x'.repeat(20)])
    expect(readRequest({ lang: 'de', instruction: long })).toBeNull()
    expect(readRequest({ lang: 'de', instruction: a })!.instruction).toBe(a)
  })
  it('hält Fragewörter und Adverbien nicht für Personen', () => {
    expect(talk('Tarek sagt: Wer sagt das denn? Juna sagt: Was sagt er dazu?').map((l) => [l[0], l[2]])).toEqual([['TAREK', 'Wer sagt das denn?'], ['JUNA', 'Was sagt er dazu?']])
    expect(talk('Juna schweigt. Jetzt sagt sie nichts mehr. Nobody says that.').every((l) => l[0] === '')).toBe(true)
    expect(talk('Dann sagt Juna leise: Wo warst du?')).toEqual([['JUNA', true, 'Wo warst du?']])
  })
  it('schneidet vor einer Ansage nichts vom Gesagten ab', () => {
    expect(talk('Juna sagt das war nicht ich Tarek sagt doch.', ['JUNA', 'TAREK'])).toEqual([['JUNA', true, 'Das war nicht ich.'], ['TAREK', true, 'Doch.']])
    expect(talk('Juna sagt ich rufe Peter sagt der Arzt')[1]).toEqual(['PETER', false, 'Der Arzt.'])
  })
})

describe('Antworten zu Diktat und Bildern', () => {
  const req = readRequest({ lang: 'de', instruction: 'x', shots: [{ framing: 'Nah', names: ['A'], stage: 'A (sitzt)', caption: 'c', covers: [2, -1, 'x'] }] })!
  const line = (o: object) => ({ type: 'dialogue', speaker: 'mira', sure: true, note: '', text: 'Hallo.', ...o })
  it('hält jede Aufgabe vollständig bereit', () => {
    for (const t of AI_TASKS) { expect(AI_SCHEMAS[t]).toBeTruthy(); expect(aiPrompt(t, req).length).toBeGreaterThan(40) }
    expect(aiPrompt('pictures', req)).toContain('<bilder>\n[0] Nah; im Bild: A (sitzt); zeigt Element 2 der Szene; c')
  })
  it('verliert keine Replik ohne Person und markiert sie', () => {
    const r = readResult('speak', { characters: [], scenes: [{ heading: { place: 'INT', location: 'Bar', sub: '', time: 'NACHT' }, lines: [line({}), line({ speaker: '', sure: true, note: '(leise)' }), { type: 'action', speaker: 'X', sure: false, text: 'Stille.' }], shots: [] }, { lines: [] }] }, req)
    expect(r.scenes).toHaveLength(1)
    expect(r.scenes[0]!.lines.map((l) => [l.speaker, l.sure, l.note])).toEqual([['MIRA', true, ''], ['', false, 'leise'], ['', true, '']])
    expect(r.characters.map((c) => c.name)).toEqual(['MIRA'])
    expect(() => readResult('speak', { scenes: [] }, req)).toThrow()
  })
  it('setzt Repliken als Name, Klammer und Dialog, Bilder zeigen auf alle drei', () => {
    const d = toTakeDraft({ heading: { place: 'INT', location: 'Bar', sub: '', time: 'NACHT' }, synopsis: '', extras: [], props: ['Glas'], lines: [{ type: 'action', speaker: '', sure: true, note: '', text: 'BEN trinkt.' }, { type: 'dialogue', speaker: 'MIRA', sure: true, note: 'leise', text: 'Komm.' }], shots: [{ size: 'nah', angle: 'normal', move: 'fest', figures: [], set: [], caption: '', covers: [1] }] },
      [{ name: 'BEN', description: '', speaks: false, pitch: 'tief' }], 'de')
    expect(d.elements.map((e) => [e.type, textOf(e)])).toEqual([['scene', 'INNEN. BAR – NACHT'], ['action', 'BEN trinkt.'], ['character', 'MIRA'], ['parenthetical', '(leise)'], ['dialogue', 'Komm.']])
    expect(d.shots[0]!.covers).toEqual(d.elements.slice(2).map((e) => e.id))
    expect(d.meta.silent).toEqual(['BEN'])
  })
  it('merkt sich Personen, ohne eigene Angaben zu überschreiben', () => {
    const cast: Record<string, CastEntry> = { MIRA: { about: 'eigene Angabe' } }
    learnPeople(cast, [{ name: 'MIRA', description: 'neu', speaks: true, pitch: 'hoch' }, { name: 'BEN', description: '28', speaks: true, pitch: 'offen' }])
    expect(cast).toEqual({ MIRA: { about: 'eigene Angabe', pitch: 'hoch' }, BEN: { about: '28' } })
  })
  it('nimmt Bildbeschreibungen nur in passender Anzahl', () => {
    expect(readResult('pictures', { looks: [{ name: 'a', look: 'alt' }], pictures: ['A sits.'] }, req)).toEqual({ looks: [{ name: 'A', look: 'alt' }], pictures: ['A sits.'] })
    expect(() => readResult('pictures', { looks: [], pictures: [] }, req)).toThrow()
  })
  it('baut den Bildauftrag aus festem Stil und prüft Vorlagen', () => {
    const ok = { kind: 'bild', size: 'totale', angle: 'vogel', picture: 'Rain.', people: [], refs: [], night: false, seed: -5.7 }
    expect(picturePrompt(readPicture(ok)!)).toMatch(/^Hand-drawn.*Extreme wide shot.*Bird's-eye.*Daylight\. Rain\. No people\.$/)
    expect(readPicture(ok)!.seed).toBe(5)
    expect(readPicture({ ...ok, refs: [{ name: 'A', image: 'data:image/png;base64,AAAA' }] })).toBeNull()
    expect(readPicture({ ...ok, refs: [{ name: 'A', image: 'data:image/jpeg;base64,' + 'A'.repeat(PICTURE.refBytes) }] })).toBeNull()
  })
})

describe('Stimmen', () => {
  it('gibt jeder Figur eine eigene Stimme und achtet die Wahl', () => {
    const v = castVoices(['OSKAR', 'JUNA', 'TAREK', 'KATE'], { JUNA: { voice: 'F2' }, OSKAR: { pitch: 'tief' }, TAREK: { pitch: 'tief', voice: 'alte-systemstimme' }, KATE: { pitch: 'hoch' } })
    expect(v.JUNA).toBe('F2')
    expect(new Set(Object.values(v)).size).toBe(4)
    expect(VOICES.find((x) => x.id === v.TAREK)!.pitch).toBe('tief')
    expect(new Set(Object.values(castVoices(Array.from({ length: 10 }, (_, i) => 'P' + i), {}))).size).toBe(10)
  })
  it('erkennt die Sprache einzelner Repliken', () => {
    for (const [t, script, want] of [['Excuse me, are you open?', 'de', 'en'], ['Wir machen erst um neun auf.', 'en', 'de'], ['Okay.', 'de', 'de'], ['Oskar!', 'en', 'en'], ['Was ist das denn?', 'de', 'de'], ['I need a new life, actually.', 'de', 'en'], ['Das ist ja nice.', 'de', 'de'], ['Schön.', 'en', 'de']] as const) expect([t, lineLang(t, script)]).toEqual([t, want])
  })
  it('bereitet Text auf und teilt lange Repliken an Sätzen', () => {
    expect(speakable('„Na ja“ – sagt er (leise) …  oder 🙂 so')).toBe('"Na ja" - sagt er … oder so.')
    const long = Array.from({ length: 12 }, (_, i) => `Das ist Satz Nummer ${i} in einer langen Rede.`).join(' ')
    const parts = sentences(long)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every((p) => p.length <= 240)).toBe(true)
    expect(parts.join(' ')).toBe(long)
    expect(sentences('x'.repeat(600)).join('')).toBe('x'.repeat(600))
  })
})

describe('Aufnahme', () => {
  const tone = (s: number, amp: number) => Float32Array.from({ length: s * RATE }, (_, i) => Math.sin(i / 5) * amp)
  it('teilt an Sprechpausen und verwirft Stille', () => {
    const out: number[] = []
    const c = new Chunker((x) => out.push(x.length / RATE))
    const feed = (a: Float32Array) => { for (let i = 0; i < a.length; i += 1000) c.push(a.slice(i, i + 1000)) }
    feed(tone(5, 0.0005)); feed(tone(4, 0.2)); feed(tone(1, 0.0005)); feed(tone(1, 0.2)); c.flush()
    expect(out).toHaveLength(2)
    expect(out[0]).toBeGreaterThan(4); expect(out[0]).toBeLessThan(5.2)
    feed(tone(40, 0.0005)); c.flush()
    expect(out).toHaveLength(2)
    feed(tone(60, 0.2)); c.flush()
    expect(Math.max(...out)).toBeLessThanOrEqual(27.1)
  })
  it('verliert beim Umrechnen in kleinen Blöcken nichts', () => {
    for (const from of [48000, 44100, 96000]) {
      const r = new Resampler(from), out: number[] = []
      for (let i = 0; i < from * 2; i += 128) out.push(...r.push(Float32Array.from({ length: Math.min(128, from * 2 - i) }, (_, k) => Math.sin(((i + k) / from) * 2 * Math.PI * 200))))
      expect(Math.abs(out.length - 2 * RATE)).toBeLessThanOrEqual(1)
      const worst = Math.max(...out.map((x, i) => Math.abs(x - Math.sin((i / RATE) * 2 * Math.PI * 200))))
      expect(worst).toBeLessThan(0.08)
    }
  })
  it('schreibt gültiges WAV mit 16 kHz', () => {
    const b = wav(new Resampler(48000).push(tone(1, 0.5))), v = new DataView(b.buffer)
    expect(String.fromCharCode(...b.slice(0, 4), ...b.slice(8, 12))).toBe('RIFFWAVE')
    expect([v.getUint32(24, true), v.getUint16(34, true), v.getUint32(40, true)]).toEqual([RATE, 16, b.length - 44])
    expect(b.length).toBe(44 + Math.floor(RATE / 3) * 2)
  })
})
