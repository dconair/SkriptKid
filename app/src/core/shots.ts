import { cueNames } from './character'
import { mentions, type SceneInfo } from './breakdown'
import { textOf, uid, type ScriptElement, type SetPiece, type Shot, type ShotFigure, type ShotSize } from './types'

export const SIZES: { id: ShotSize; label: string; short: string; en: string }[] = [
  { id: 'totale', label: 'Totale', short: 'T', en: 'LS' },
  { id: 'halbtotale', label: 'Halbtotale', short: 'HT', en: 'FS' },
  { id: 'amerikanisch', label: 'Amerikanisch', short: 'A', en: 'AS' },
  { id: 'halbnah', label: 'Halbnah', short: 'HN', en: 'MS' },
  { id: 'nah', label: 'Nah', short: 'N', en: 'MCU' },
  { id: 'gross', label: 'Groß', short: 'G', en: 'CU' },
  { id: 'detail', label: 'Detail', short: 'D', en: 'ECU' },
]
export const ANGLES = [
  { id: 'normal', label: 'Augenhöhe' }, { id: 'untersicht', label: 'Untersicht' }, { id: 'aufsicht', label: 'Aufsicht' },
  { id: 'vogel', label: 'Vogelperspektive' }, { id: 'schraeg', label: 'Gekippt' },
] as const
export const MOVES = [
  { id: 'fest', label: 'Feste Kamera' }, { id: 'schwenk-links', label: 'Schwenk links' }, { id: 'schwenk-rechts', label: 'Schwenk rechts' },
  { id: 'neigen-hoch', label: 'Neigen hoch' }, { id: 'neigen-runter', label: 'Neigen runter' }, { id: 'ranfahrt', label: 'Ranfahrt' },
  { id: 'rueckfahrt', label: 'Rückfahrt' }, { id: 'mitfahrt', label: 'Mitfahrt' }, { id: 'handkamera', label: 'Handkamera' },
] as const
export const SET_LABELS: Record<SetPiece, string> = {
  tisch: 'Tisch', stuhl: 'Stuhl', bett: 'Bett', sofa: 'Sofa', fenster: 'Fenster', tuer: 'Tür', lampe: 'Lampe', regal: 'Regal',
  theke: 'Theke', treppe: 'Treppe', auto: 'Auto', baum: 'Baum', haeuser: 'Häuser', strasse: 'Straße', berge: 'Berge',
  wasser: 'Wasser', laterne: 'Laterne', bank: 'Bank',
}

/** 0 → A, 25 → Z, 26 → AA */
export const shotLetter = (i: number) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26))

/** Wörter im Text, die eine Kulisse nahelegen */
const SET_WORDS: [RegExp, SetPiece][] = [
  [/tisch|küche|pult|büro|table|desk|kitchen/i, 'tisch'], [/\bbett|schlafzimmer|\bbed(?:room)?\b/i, 'bett'], [/sofa|couch|wohnzimmer|living room/i, 'sofa'],
  [/fenster|window/i, 'fenster'], [/\btür|tuer|flur|door|hallway/i, 'tuer'], [/regal|bibliothek|archiv|laden|shelf|library|shop/i, 'regal'],
  [/theke|\bbar\b|tresen|kneipe|café|cafe|counter|\bpub\b/i, 'theke'], [/treppe|stairs/i, 'treppe'], [/auto|wagen|taxi|parkplatz|\bcar\b|parking/i, 'auto'],
  [/baum|wald|park\b|garten|tree|forest|garden/i, 'baum'], [/stadt|häuser|gasse|dorf|city|street|town/i, 'haeuser'],
  [/straße|strasse|street|road|autobahn/i, 'strasse'], [/berg|gebirge|alm|mountain/i, 'berge'], [/meer|see\b|fluss|hafen|strand|deich|sea|lake|river|beach|harbou?r/i, 'wasser'],
  [/laterne|lantern|lamppost/i, 'laterne'], [/\bbank\b|haltestelle|bahnsteig|bench|bus stop|platform/i, 'bank'], [/lampe|lamp\b/i, 'lampe'], [/stuhl|chair/i, 'stuhl'],
]
export function guessSet(text: string, exterior: boolean): SetPiece[] {
  const outdoor = new Set<SetPiece>(['baum', 'haeuser', 'strasse', 'berge', 'wasser', 'laterne', 'auto', 'bank'])
  const hits = SET_WORDS.filter(([re, s]) => re.test(text) && (exterior || !outdoor.has(s))).map(([, s]) => s)
  const pick = [...new Set(hits)].slice(0, 3)
  return pick.length ? pick : exterior ? ['haeuser'] : ['fenster', 'tisch']
}

const short = (text: string, max = 110) => {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const sentence = t.slice(0, max).match(/^.*[.!?…](?=\s)/)
  return sentence ? sentence[0] : t.slice(0, max).replace(/\s+\S*$/, '') + ' …'
}

/**
 * Erste Auflösung ohne KI: Totale zum Ankommen, ein Bild pro Handlungsabsatz,
 * Schuss und Gegenschuss im Dialog. Jedes Element landet in genau einem Bild.
 */
export function autoShots(elements: ScriptElement[], scene: SceneInfo): Shot[] {
  const body = elements.slice(scene.from + 1, scene.to)
  const exterior = scene.heading.place === 'EXT'
  const night = scene.tone.endsWith('nacht')
  const people = [...scene.speaking, ...scene.silent]
  const set = guessSet(scene.title + ' ' + body.filter((e) => e.type === 'action').map(textOf).join(' '), exterior)
  const seat = (name: string) => { const i = people.indexOf(name); return people.length > 1 ? (i % 2 ? 0.66 : 0.36) : 0.5 }
  const text = body.map(textOf).join(' ')
  const pose = /\bsitz|bank|stuhl|steuer|sofa|\bsits?\b/i.test(text) ? 'sitzt' as const : 'steht' as const
  const figure = (name: string, x = seat(name)): ShotFigure => ({ name, x, facing: x < 0.5 ? 'rechts' : x > 0.5 ? 'links' : 'kamera', pose })
  const mentioned = (t: string) => people.filter((n) => mentions(n, t))
  const make = (size: ShotSize, figures: ShotFigure[], caption: string, covers: string[]): Shot => ({
    id: uid('s'), size, angle: 'normal', move: 'fest', figures, set: size === 'gross' || size === 'nah' ? set.slice(0, 1) : set,
    exterior, night, caption, covers, strokes: [],
  })

  const shots: Shot[] = []
  let speaker = ''
  let block: string[] = []
  let line = ''
  let turns = 0
  const flush = () => {
    if (!block.length) return
    const size: ShotSize = turns % 3 === 2 ? 'gross' : turns % 2 ? 'nah' : 'halbnah'
    const other = people.find((n) => n !== speaker && scene.speaking.includes(n))
    const figs = size === 'halbnah' && other ? [figure(speaker), figure(other)] : [{ ...figure(speaker), x: 0.5 }]
    shots.push(make(size, figs, `${speaker}: „${short(line, 80)}“`, block))
    block = []; line = ''; turns++
  }
  for (const e of body) {
    const t = textOf(e).trim()
    if (e.type === 'character') { flush(); speaker = cueNames(t)[0] ?? ''; block = [e.id] }
    else if (e.type === 'parenthetical') block.push(e.id)
    else if (e.type === 'dialogue') { block.push(e.id); line ||= t }
    else if ((e.type === 'action' || e.type === 'shot') && t) {
      flush()
      const here = mentioned(t)
      const first = !shots.length
      shots.push(make(first ? 'totale' : here.length > 1 ? 'halbtotale' : here.length ? 'halbnah' : 'halbtotale', (here.length || !first ? here : people.slice(0, 1)).slice(0, 3).map((n) => figure(n)), short(t), [e.id]))
    }
  }
  flush()
  return shots
}

/** Bilder, deren Skriptstelle gelöscht wurde, und Skriptstellen ohne Bild */
export function coverage(elements: ScriptElement[], scene: SceneInfo, shots: Shot[]): { orphaned: string[]; uncovered: string[] } {
  const body = elements.slice(scene.from + 1, scene.to)
  const ids = new Set(body.map((e) => e.id))
  const covered = new Set(shots.flatMap((s) => s.covers))
  return {
    orphaned: shots.filter((s) => s.covers.length && !s.covers.some((c) => ids.has(c))).map((s) => s.id),
    uncovered: body.filter((e) => (e.type === 'action' || e.type === 'dialogue') && textOf(e).trim() && !covered.has(e.id)).map((e) => e.id),
  }
}
