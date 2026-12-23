import type { Lang } from './types'

export type Place = 'INT' | 'EXT' | 'INT/EXT'
export type DayPart = 'tag' | 'nacht' | 'morgen' | 'abend' | ''

export interface Heading {
  place: Place | ''
  /** Hauptort, z. B. „WOHNUNG ANNA“ */
  location: string
  /** Unterort, z. B. „KÜCHE“ */
  sub: string
  /** Tageszeit wie geschrieben */
  time: string
  dayPart: DayPart
}

// Ä, Ö, Ü gehören zu den Wortzeichen, deshalb kein \b verwenden.
const PLACE_WORDS: [RegExp, Place][] = [
  [/^(?:INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|I\s*\/\s*E|E\s*\/\s*I|INNEN\s*\/\s*(?:AUSSEN|AUßEN|AUẞEN)|(?:AUSSEN|AUßEN|AUẞEN)\s*\/\s*INNEN)(?![\p{L}])\.?\s*/iu, 'INT/EXT'],
  [/^(?:INT|INNEN)(?![\p{L}])\.?\s*/iu, 'INT'],
  [/^(?:EXT|AUSSEN|AUßEN|AUẞEN)(?![\p{L}])\.?\s*/iu, 'EXT'],
]

const TIME_WORDS: [RegExp, DayPart][] = [
  [/(?:^|[^\p{L}])(?:NACHT|NIGHT|MITTERNACHT|MIDNIGHT)(?![\p{L}])/iu, 'nacht'],
  [/(?:^|[^\p{L}])(?:ABEND|DÄMMERUNG|EVENING|DUSK|SUNSET)(?![\p{L}])/iu, 'abend'],
  [/(?:^|[^\p{L}])(?:MORGEN|MORGENS|MORNING|DAWN|SUNRISE|MORGENGRAUEN)(?![\p{L}])/iu, 'morgen'],
  [/(?:^|[^\p{L}])(?:TAG|DAY|MITTAG|NACHMITTAG|NOON|AFTERNOON|VORMITTAG)(?![\p{L}])/iu, 'tag'],
]
const CONTINUITY = /^(?:SPÄTER|KURZ DARAUF|DIREKT DANACH|DURCHGEHEND|WEITER|LATER|CONTINUOUS|MOMENTS LATER|SAME(?: TIME)?|GLEICHZEITIG)(?![\p{L}])/iu

/**
 * Beginnt der Text wie eine Szenenüberschrift? „Innen“ und „Außen“ sind auch gewöhnliche
 * Satzanfänge („Außen heult der Wind.“), deshalb zählen sie nur mit Punkt, Schrägstrich oder in Versalien.
 */
export function looksLikeHeading(text: string): boolean {
  if (/^(?:INT|EXT|EST|INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|I\s*\/\s*E)(?:\.\s*|\s+)/i.test(text)) return true
  if (/^(?:INNEN|AUSSEN|AUßEN)(?:\s*\/\s*(?:INNEN|AUSSEN|AUßEN))?(?:\.|\s*\/)/iu.test(text)) return true
  return /^(?:INNEN|AUSSEN|AUßEN)\s+/u.test(text)
}

/** Steht vorn schon innen oder außen? Für Zeilen, die bereits Überschrift sind. */
export const hasPlace = (text: string) => /^(?:INT|EXT|EST|I\s*\/\s*E|INNEN|AUSSEN|AUßEN)(?![\p{L}])/iu.test(text)

export function dayPartOf(text: string): DayPart {
  for (const [re, part] of TIME_WORDS) if (re.test(text)) return part
  return ''
}

/**
 * Zerlegt eine Szenenüberschrift. Versteht die internationale Reihenfolge
 * „INT. KÜCHE – NACHT“ und die deutsche „KÜCHE – INNEN/NACHT“.
 */
export function parseHeading(raw: string): Heading {
  let rest = raw.trim().replace(/\s+/g, ' ')
  let place: Place | '' = ''
  let time = ''

  for (const [re, p] of PLACE_WORDS) {
    if (re.test(rest)) { place = p; rest = rest.replace(re, ''); break }
  }
  // „INNEN / NACHT  KÜCHE“: Tageszeit direkt nach dem Ortstyp
  const lead = place && rest.match(/^\/\s*(\p{L}+)\.?\s*[-–—,]?\s*/u)
  if (lead && dayPartOf(lead[1]!)) { time = lead[1]!; rest = rest.slice(lead[0].length) }

  // Nur Striche mit Leerraum trennen, damit „S-BAHN“ heil bleibt.
  const parts = rest.split(/\s+[-–—]+\s+|\s*[–—]\s*/).map((s) => s.trim()).filter(Boolean)

  if (!place && parts.length > 1) {
    const last = parts[parts.length - 1]!
    const m = last.match(/^(INNEN\s*\/\s*AUSSEN|INNEN|AUSSEN|AUßEN|INT\.?|EXT\.?)\s*[\/,]\s*(.+)$/iu)
    if (m) {
      place = /\//.test(m[1]!) ? 'INT/EXT' : /^I/i.test(m[1]!) ? 'INT' : 'EXT'
      time = m[2]!
      parts.pop()
    }
  }
  if (!time && parts.length > 1) {
    const last = parts[parts.length - 1]!
    if (dayPartOf(last) || CONTINUITY.test(last)) { time = last; parts.pop() }
  }
  let location = parts.shift() ?? ''
  let sub = parts.join(' – ')
  if (!sub && location.includes(' / ')) {
    const [a, ...b] = location.split(' / ')
    location = a!.trim(); sub = b.join(' / ').trim()
  }
  return { place, location, sub, time, dayPart: dayPartOf(time) }
}

export function placeWord(place: Place | '', lang: Lang): string {
  if (!place) return ''
  if (lang === 'en') return place === 'INT/EXT' ? 'INT./EXT.' : place + '.'
  return place === 'INT' ? 'INNEN.' : place === 'EXT' ? 'AUSSEN.' : 'INNEN/AUSSEN.'
}

export function formatHeading(h: { place: Place | ''; location: string; sub?: string; time: string }, lang: Lang): string {
  const loc = [h.location, h.sub].filter(Boolean).join(' – ')
  return [[placeWord(h.place, lang), loc].filter(Boolean).join(' '), h.time].filter(Boolean).join(' – ').toUpperCase()
}

export type StripTone = 'innen-tag' | 'aussen-tag' | 'innen-nacht' | 'aussen-nacht'
/** Farbe des Streifens auf dem Drehplan-Board. */
export function stripTone(h: Heading): StripTone {
  const night = h.dayPart === 'nacht' || h.dayPart === 'abend'
  const ext = h.place === 'EXT'
  return ext ? (night ? 'aussen-nacht' : 'aussen-tag') : night ? 'innen-nacht' : 'innen-tag'
}
