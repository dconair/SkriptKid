import { parseFdx, toFdx } from './fdx'
import { parseFountain, toFountain, type ParsedScript } from './fountain'
import { ELEMENT_TYPES, uid, type FormatId, type Lang, type Project, type ScriptElement } from './types'

export function newProject(over: Partial<Project> = {}): Project {
  return {
    id: uid('p'), title: 'Ohne Titel', author: '', contact: '', draft: '', lang: 'de', format: 'a4', sceneNumbers: false,
    elements: [], shots: {}, scenes: {}, cast: {}, updatedAt: Date.now(), ...over,
  }
}

const FILE_KIND = 'skriptkid-projekt'
/** Vollständige Sicherung samt Storyboard; Fountain und FDX kennen keine Bilder. */
export const toProjectFile = (p: Project) => JSON.stringify({ kind: FILE_KIND, version: 1, project: p })

function readProjectFile(text: string): Project {
  const bad = new Error('Diese Datei ist keine SkriptKid-Sicherung.')
  let v: { kind?: string; project?: Partial<Project> }
  try { v = JSON.parse(text) as typeof v } catch { throw bad }
  const p = v?.project
  if (v?.kind !== FILE_KIND || !p || !Array.isArray(p.elements)) throw bad
  const elements = p.elements.filter((e): e is ScriptElement => !!e && (ELEMENT_TYPES as readonly string[]).includes(e.type) && Array.isArray(e.runs))
    .map((e) => ({ ...e, id: String(e.id || uid()), runs: e.runs.map((r) => ({ ...r, text: String(r?.text ?? '') })) }))
  const base = newProject()
  const rec = <T>(x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, T>) : {})
  return {
    ...base, title: String(p.title || base.title), author: String(p.author ?? ''), contact: String(p.contact ?? ''), draft: String(p.draft ?? ''),
    lang: p.lang === 'en' ? 'en' : 'de', format: p.format === 'letter' ? 'letter' : 'a4', sceneNumbers: !!p.sceneNumbers,
    elements, shots: rec(p.shots), scenes: rec(p.scenes), cast: rec(p.cast),
  }
}

const englishHeadings = (els: ScriptElement[]) => {
  const heads = els.filter((e) => e.type === 'scene').map((e) => e.runs.map((r) => r.text).join('').toUpperCase())
  const en = heads.filter((h) => /\b(?:DAY|NIGHT|MORNING|EVENING|LATER|CONTINUOUS)\b/.test(h)).length
  return en > heads.length / 2
}

export function importFile(name: string, text: string): Project {
  if (/^\s*\{/.test(text) && text.includes(FILE_KIND)) return readProjectFile(text)
  const fdx = /<FinalDraft[\s>]/.test(text.slice(0, 2000))
  const s: ParsedScript = fdx ? parseFdx(text) : parseFountain(text)
  if (!s.elements.length) throw new Error('In dieser Datei steht kein Skript, das sich lesen lässt.')
  const lang: Lang = englishHeadings(s.elements) ? 'en' : 'de'
  const format: FormatId = lang === 'en' ? 'letter' : 'a4'
  return newProject({
    title: s.title || name.replace(/(?:\.(?:fountain|fdx|txt|xml))+$/i, '') || 'Ohne Titel',
    author: s.author, contact: s.contact, draft: s.draft, ...(s.extra.length && { extra: s.extra }), elements: s.elements, lang, format, sceneNumbers: s.elements.some((e) => e.sceneNumber),
  })
}

export const exportFountain = (p: Project) => toFountain(p.elements, p)
export const exportFdx = (p: Project) => toFdx(p.elements, p)
