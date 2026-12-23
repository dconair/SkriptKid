export interface WrapLine { start: number; end: number }

const isMark = (c: number) => c >= 0x300 && c <= 0x36f

/** Rasterbreite eines Textes: ein Feld pro sichtbarem Zeichen. */
export function cells(text: string): number {
  let n = 0
  for (const ch of text) if (!isMark(ch.codePointAt(0)!)) n++
  return n
}

/** Darf nach Zeichen `a` umbrochen werden, wenn `b` folgt? (Teilmenge von UAX #14) */
function breakAfter(a: string, b: string): boolean {
  if (a === ' ' || a === '\t') return b !== ' ' && b !== '\t'
  if (a === '-') return /\p{L}/u.test(b)
  if (a === '–' || a === '—') return b !== ' ' && !/[.,;:!?…)\]“”"»]/.test(b)
  if (b === '—') return a !== ' ' && /[\p{L}\p{N}]/u.test(a)
  return false
}

/**
 * Zeilenumbruch im Zeichenraster. Leerzeichen am Zeilenende hängen über,
 * so wie `white-space: pre-wrap` im Editor. Liefert Bereiche in UTF-16-Offsets.
 */
export function wrap(text: string, width: number): WrapLine[] {
  const lines: WrapLine[] = []
  let start = 0
  let col = 0
  let lastBreak = -1
  let i = 0
  while (i < text.length) {
    const cp = text.codePointAt(i)!
    const ch = String.fromCodePoint(cp)
    if (ch === '\n') {
      lines.push({ start, end: i + 1 })
      i++; start = i; col = 0; lastBreak = -1
      continue
    }
    const w = isMark(cp) ? 0 : 1
    const space = ch === ' ' || ch === '\t'
    if (!space && col + w > width) {
      const cut = lastBreak > start ? lastBreak : i
      lines.push({ start, end: cut })
      start = cut
      col = cells(text.slice(start, i))
      lastBreak = -1
    }
    col += w
    i += ch.length
    if (i < text.length && breakAfter(ch, String.fromCodePoint(text.codePointAt(i)!))) lastBreak = i
  }
  lines.push({ start, end: text.length })
  return lines
}

/** Offsets direkt nach Satzenden (inklusive Leerraum). Abkürzungen werden übersprungen. */
export function sentenceEnds(text: string): number[] {
  const out: number[] = []
  const re = /[.!?…]+[“”"«»')\]]*\s+/gu
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const end = m.index + m[0].length
    if (end >= text.length) break
    // Nur die letzten Zeichen ansehen, sonst wächst der Aufwand quadratisch.
    const word = text.slice(Math.max(0, m.index - 24), m.index + 1).match(/([\p{L}]+|\d+)\.$/u)?.[1]
    if (word && m[0].startsWith('.') && !m[0].startsWith('..')) {
      if (word.length === 1 || /^\d+$/.test(word) || /^(?:Dr|Prof|Hr|Fr|Nr|St|ca|bzw|usw|etc|evtl|inkl|Mr|Mrs|Ms|Str|Tel|Abs)$/i.test(word)) continue
    }
    if (!/[\p{Lu}\p{N}„“"«»'(\[–—…]/u.test(text[end]!)) continue
    out.push(end)
  }
  return out
}
