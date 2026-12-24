import type { Lang } from './types'

/** Die zehn mitgelieferten Stimmen (Supertonic 3), sortiert von hoch nach tief. Alle sprechen Deutsch und Englisch. */
export type Pitch = 'hoch' | 'tief'
const ORDER: [Pitch, string[]][] = [['hoch', ['F2', 'F4', 'F1', 'F3', 'F5']], ['tief', ['M1', 'M4', 'M2', 'M3', 'M5']]]
export const VOICES: { id: string; label: string; pitch: Pitch }[] = ORDER.flatMap(([pitch, ids]) => ids.map((id, i) => ({ id, pitch, label: `${pitch === 'hoch' ? 'Hohe' : 'Tiefe'} Stimme ${i + 1}` })))
export const isVoice = (id: string | undefined): id is string => VOICES.some((v) => v.id === id)

/**
 * Gibt jeder Figur eine eigene Stimme. Eine gewählte Stimme gilt immer, die übrigen
 * werden reihum verteilt, damit sich in einem Gespräch niemand gleich anhört.
 */
export function castVoices(names: string[], cast: Record<string, { voice?: string; pitch?: Pitch }>): Record<string, string> {
  const out: Record<string, string> = {}
  const used = new Map<string, number>()
  const take = (name: string, id: string) => { out[name] = id; used.set(id, (used.get(id) ?? 0) + 1) }
  for (const n of names) { const v = cast[n]?.voice; if (isVoice(v)) take(n, v) }
  for (const n of names) {
    if (out[n]) continue
    const want = cast[n]?.pitch ?? (['tief', 'hoch'] as const)[Object.keys(out).length % 2]!
    const pool = VOICES.filter((v) => v.pitch === want).sort((a, b) => (used.get(a.id) ?? 0) - (used.get(b.id) ?? 0))
    take(n, pool[0]!.id)
  }
  return out
}

const COMMON: Record<Lang, RegExp> = {
  de: /(?<!\p{L})(?:ich|du|er|sie|wir|ihr|der|die|das|den|dem|ein|eine|einen|und|oder|nicht|ist|sind|war|hast|habe|hat|mit|auf|für|von|zu|zum|zur|dass|wie|was|wer|wo|warum|noch|schon|ja|nein|doch|mal|kein|keine|mir|mich|dir|dich|hier|nur|aber|wenn|dann|jetzt|bitte|danke|los|gut)(?!\p{L})/giu,
  en: /(?<!\p{L})(?:i|you|he|she|we|they|the|a|an|and|or|not|is|are|was|were|have|has|had|with|on|for|of|to|that|how|what|who|where|why|still|already|yes|no|my|me|your|here|only|but|if|then|now|please|thanks|just|don't|it's|i'm|you're|can't|won't|it|this|do|did|will|go|get)(?!\p{L})/giu,
}
/** Sprache einer einzelnen Replik. Im Zweifel gilt die Sprache des Skripts. */
export function lineLang(text: string, script: Lang): Lang {
  const t = text.replace(/’/g, "'")
  const de = (t.match(COMMON.de)?.length ?? 0) + (/[äöüß]/i.test(t) ? 2 : 0)
  const en = t.match(COMMON.en)?.length ?? 0
  if (de === en) return script
  const other: Lang = script === 'de' ? 'en' : 'de'
  const [own, foreign] = script === 'de' ? [de, en] : [en, de]
  return foreign > own + 1 || (own === 0 && foreign > 0) ? other : script
}

const SYMBOLS: [RegExp, string][] = [
  [/\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}\u200d\ufe0f♥☆♡©\\]/gu, ''], [/[–‑—]/g, '-'], [/[¯_[\]|/#→←]/g, ' '], [/[“”„«»‟]/g, '"'], [/[‘’‚´`]/g, "'"],
  [/@/g, ' at '], [/\s+([,.!?;:'])/g, '$1'], [/(["'`])\1+/g, '$1'], [/\s+/g, ' '],
]
/** Bereitet Text so auf, wie das Stimmenmodell ihn gelernt hat. */
export function speakable(text: string): string {
  let t = text.normalize('NFC').replace(/\([^)]*\)/g, ' ')
  for (const [re, to] of SYMBOLS) t = t.replace(re, to)
  t = t.trim()
  if (t && !/[.!?;:,'")}…]$/.test(t)) t += '.'
  return t
}

/** Lange Repliken in Sätze teilen; das Modell ist für kurze Stücke gemacht. */
export function sentences(text: string, max = 240): string[] {
  if (text.length <= max) return text ? [text] : []
  const out: string[] = []
  for (const part of text.match(/[^.!?…]+(?:[.!?…]+["')]*|$)\s*/g) ?? [text]) {
    const last = out[out.length - 1]
    if (last !== undefined && last.length + part.length <= max) out[out.length - 1] = last + part
    else if (part.length <= max) out.push(part)
    else out.push(...(part.match(new RegExp(`.{1,${max}}(?:\\s|$)|.{1,${max}}`, 'gs')) ?? [part]))
  }
  return out.map((s) => s.trim()).filter(Boolean)
}
