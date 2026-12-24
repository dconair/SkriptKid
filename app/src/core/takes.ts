import type { AiLine, AiPerson, AiTake, AiTakeScene } from '../../../shared/ai'
import { looksLikeHeading, parseHeading } from './heading'

const SAYS = 'sagt|fragt|antwortet|meint|ruft|flüstert|erwidert|entgegnet|murmelt|schreit|sagte|fragte|says|said|asks|asked|answers|replies|shouts|whispers|yells|mutters'
const NOTE: Record<string, string> = { flüstert: 'flüstert', murmelt: 'murmelt', schreit: 'schreit', ruft: 'ruft', whispers: 'whispers', mutters: 'mutters', shouts: 'shouts', yells: 'yells' }
const HOW = 'leise|laut|ruhig|wütend|zögernd|quietly|loudly|calmly|angrily|softly'
/** Wörter, die vor „sagt“ stehen können, ohne jemanden zu benennen: „Wer sagt das?“, „Jetzt sagt sie nichts mehr.“ */
const NOBODY = /^(?:wer|was|wo|wie|wann|warum|wieso|weshalb|jetzt|nun|aber|doch|hier|dort|da|so|das|dies|dieser|niemand|keiner|jemand|man|einer|alle|alles|manchmal|später|oder|denn|dass|wenn|als|ob|mein|meine|dein|deine|sein|seine|ihr|ihre|who|what|when|where|why|how|nobody|somebody|everybody|someone|everyone|anyone|this|that|it|now|but|here|there|my|your|his|her|if|as)$/i
const PRONOUN = /^(?:er|sie|es|der|die|he|she|they)$/i
const FILLER = /^(?:und|dann|darauf|daraufhin|and|then)$/i

const cue = new RegExp(`(?<![\\p{L}\\p{N}])((?:\\p{L}[\\p{L}-]*\\s+){0,3}?)(\\p{L}[\\p{L}-]*)\\s+(${SAYS})(?:\\s+(${HOW}))?(?!\\p{L})\\s*[:,.]?\\s*`, 'giu')
/** „Dann fragt Juna leise“ wird zu „dann Juna fragt leise“. */
const turned = new RegExp(`(?<!\\p{L})(dann|darauf|daraufhin|da|jetzt|und|then)\\s+(${SAYS})\\s+(\\p{Lu}[\\p{L}-]*)(?!\\p{L})`, 'giu')
/** Überschrift am Anfang einer Zeile: Innen/Außen, Ort, bis zum Satzende. Der Rest der Zeile gehört zur Szene. */
const headline = /^((?:INT\.?\s*\/\s*EXT|INT|EXT|INNEN\s*\/\s*AU(?:SS|ß)EN|INNEN|AU(?:SS|ß)EN)\.?\s*[^.!?\n]*)(?:[.!?]\s*|$)/iu
const label = /^(\p{Lu}[\p{L}-]*(?: \p{Lu}[\p{L}-]*)?)\s*:\s*/u

/** Teilt sehr lange Diktate an einem Satzende: Der Anfang wird geordnet, der Rest bleibt stehen. */
export function firstPart(text: string, max: number): [string, string] {
  if (text.length <= max) return [text, '']
  const head = text.slice(0, max)
  const cut = Math.max(...['\n', '. ', '! ', '? '].map((s) => head.lastIndexOf(s)))
  const at = cut > max / 2 ? cut + 1 : head.lastIndexOf(' ') > 0 ? head.lastIndexOf(' ') : max
  return [text.slice(0, at).trim(), text.slice(at).trim()]
}

/**
 * Ordnet Eingesprochenes ohne Claude: Erkennt „Juna sagt …“, „Juna: …“ und Überschriften.
 * Alles andere ist geraten und wird zur Prüfung markiert.
 */
export function parseTake(raw: string, known: string[]): AiTake {
  const names = new Map(known.map((n) => [n.toUpperCase(), n.toUpperCase()]))
  const scenes: AiTakeScene[] = []
  const open = (heading: AiTakeScene['heading']) => { const s: AiTakeScene = { heading, synopsis: '', extras: [], props: [], lines: [], shots: [] }; scenes.push(s); return s }
  let scene: AiTakeScene | null = null
  /** Die letzten beiden Sprechenden, jüngste zuerst */
  let last: string[] = []
  const tidy = (s: string) => { const t = s.replace(/\s+/g, ' ').replace(/^[„“"'\s,]+|[„“"'\s,]+$/g, ''); return t && t[0]!.toUpperCase() + t.slice(1) + (/[.!?…]$/.test(t) ? '' : '.') }
  const push = (l: AiLine) => { if (l.text) (scene ??= open({ place: 'INT', location: '', sub: '', time: '' })).lines.push(l) }
  const speak = (speaker: string, sure: boolean, note: string, text: string) => {
    push({ type: 'dialogue', speaker, sure: sure && !!speaker, note, text: tidy(text) })
    if (speaker) last = [speaker, ...last.filter((n) => n !== speaker)].slice(0, 2)
  }
  for (let line of raw.split(/\n+/).map((s) => s.trim()).filter(Boolean)) {
    const top = looksLikeHeading(line) ? line.match(headline) : null
    if (top) {
      const h = parseHeading(top[1]!.replace(/,\s*(?=\p{L}+$)/u, ' – '))
      scene = open({ place: h.place || 'INT', location: h.location, sub: h.sub, time: h.time }); last = []
      line = line.slice(top[0].length).trim()
      if (!line) continue
    }
    line = line.replace(turned, (all, lead: string, verb: string, name: string) => (NOBODY.test(name) || PRONOUN.test(name) ? all : `${lead} ${name} ${verb}`))
    const tag = line.match(label)
    if (tag && tag[1]!.length < 30) { names.set(tag[1]!.toUpperCase(), tag[1]!.toUpperCase()); speak(tag[1]!.toUpperCase(), true, '', line.slice(tag[0].length)); continue }
    const hits = [...line.matchAll(cue)].map((m) => {
      const word = m[2]!
      const pronoun = PRONOUN.test(word)
      const known = names.has(word.toUpperCase())
      const isName = known || (/^\p{Lu}/u.test(word) && !pronoun && !FILLER.test(word) && !NOBODY.test(word))
      // Vor dem Namen dürfen nur Füllwörter stehen, sonst gehören sie noch zum Text davor.
      const lead = [...m[1]!.matchAll(/\S+/g)]
      let keep = lead.length
      while (keep > 0 && FILLER.test(lead[keep - 1]![0])) keep--
      const cut = m.index + (keep ? lead[keep - 1]!.index + lead[keep - 1]![0].length : 0)
      return { from: cut, to: m.index + m[0].length, ok: isName || pronoun, name: isName ? word.toUpperCase() : (last[1] ?? ''), named: isName,
        // Ein fremder Name mitten im Satz kann auch Teil des Gesagten sein.
        sure: known || (isName && (keep < lead.length || /(?:^|[.!?…:]\s*)$/.test(line.slice(0, cut)))), note: m[4]?.toLowerCase() ?? NOTE[m[3]!.toLowerCase()] ?? '' }
    }).filter((h) => h.ok)
    if (!hits.length) {
      // Ein Absatz ohne Ansage nach Dialog ist wohl die Antwort, sonst Handlung.
      if (last.length) speak(last[1] ?? '', false, '', line)
      else push({ type: 'action', speaker: '', sure: true, note: '', text: tidy(line) })
      continue
    }
    const before = line.slice(0, hits[0]!.from)
    if (before.trim()) push({ type: 'action', speaker: '', sure: true, note: '', text: tidy(before) })
    hits.forEach((h, i) => {
      if (h.named) names.set(h.name, h.name)
      speak(h.named ? h.name : (last[1] ?? h.name), h.sure, h.note, line.slice(h.to, hits[i + 1]?.from ?? line.length))
    })
  }
  const speaking = new Set(scenes.flatMap((s) => s.lines.map((l) => l.speaker)).filter(Boolean))
  return { scenes, characters: [...speaking].map((name): AiPerson => ({ name, description: '', speaks: true, pitch: 'offen' })) }
}
