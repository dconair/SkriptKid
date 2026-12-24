import { parseFdx, toFdx } from './fdx'
import { parseFountain, toFountain, type ParsedScript } from './fountain'
import { ANGLES, MOVES, SET_LABELS, SIZES } from './shots'
import { HAIR } from './sketch'
import { ELEMENT_TYPES, uid, type CastEntry, type FormatId, type Lang, type Project, type SceneMeta, type ScriptElement, type SetPiece, type Shot, type ShotFigure, type Stroke } from './types'

export function newProject(over: Partial<Project> = {}): Project {
  return {
    id: uid('p'), title: 'Ohne Titel', author: '', contact: '', draft: '', lang: 'de', format: 'a4', sceneNumbers: false,
    elements: [], shots: {}, scenes: {}, cast: {}, updatedAt: Date.now(), ...over,
  }
}

const FILE_KIND = 'skriptkid-projekt'
/** Vollständige Sicherung samt Storyboard; Fountain und FDX kennen keine Bilder. */
export const toProjectFile = (p: Project) => JSON.stringify({ kind: FILE_KIND, version: 1, project: p })

type Raw = Record<string, unknown>
const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const raws = (v: unknown, max: number): Raw[] => (Array.isArray(v) ? v.filter(isRaw).slice(0, max) : [])
const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '')
const strs = (v: unknown, max = 200) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 200)))].slice(0, max) : [])
const pick = <T extends string>(list: readonly T[], v: unknown, or: T): T => (list.includes(v as T) ? (v as T) : or)
const num = (v: unknown, min: number, max: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : or)
/** Fremde Schlüssel landen in Objekten ohne Prototyp-Tricks. */
const table = <T>(v: unknown, read: (x: unknown) => T): Record<string, T> =>
  Object.fromEntries((isRaw(v) ? Object.entries(v) : []).filter(([k]) => k !== '__proto__' && k.length < 200).map(([k, x]) => [k, read(x)]))

const isImage = (v: unknown): v is string => typeof v === 'string' && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]*$/.test(v)

const readShot = (v: Raw): Shot => ({
  id: str(v.id, 60) || uid('s'),
  size: pick(SIZES.map((x) => x.id), v.size, 'halbnah'), angle: pick(ANGLES.map((x) => x.id), v.angle, 'normal'), move: pick(MOVES.map((x) => x.id), v.move, 'fest'),
  figures: raws(v.figures, 5).map((f): ShotFigure => ({ name: str(f.name, 100), x: num(f.x, 0, 1, 0.5), facing: pick(['kamera', 'links', 'rechts', 'weg'], f.facing, 'kamera'), pose: pick(['steht', 'sitzt', 'geht', 'liegt'], f.pose, 'steht') })),
  set: strs(v.set, 4).filter((x): x is SetPiece => Object.hasOwn(SET_LABELS, x)),
  exterior: v.exterior === true, night: v.night === true, caption: str(v.caption), covers: strs(v.covers, 400),
  strokes: raws(v.strokes, 5000).map((s): Stroke => ({ d: str(s.d, 100000), w: num(s.w, 0.5, 80, 3), tone: pick(['tusche', 'marker', 'weiss'], s.tone, 'tusche') })),
  ...(typeof v.seconds === 'number' && { seconds: num(v.seconds, 1, 120, 3) }),
  ...(isImage(v.image) && { image: v.image, ...(v.drawn === true && { drawn: true }) }),
  ...(str(v.picture, 900) && { picture: str(v.picture, 900) }),
})

/** Sicherungen können beschädigt oder fremd sein: Nur bekannte Felder mit gültigen Werten kommen herein. */
function readProjectFile(text: string): Project {
  const bad = new Error('Diese Datei ist keine SkriptKid-Sicherung.')
  let v: unknown
  try { v = JSON.parse(text) } catch { throw bad }
  const p = isRaw(v) && v.kind === FILE_KIND && isRaw(v.project) ? v.project : null
  if (!p || !Array.isArray(p.elements)) throw bad
  const seen = new Set<string>()
  const elements = raws(p.elements, 50000).filter((e) => (ELEMENT_TYPES as readonly unknown[]).includes(e.type)).map((e): ScriptElement => {
    let id = str(e.id, 60)
    // „constructor“ und Ähnliches gibt es auf jedem Objekt schon.
    if (!id || seen.has(id) || id in {}) id = uid()
    seen.add(id)
    return {
      id, type: e.type as ScriptElement['type'],
      runs: raws(e.runs, 5000).map((r) => ({ text: str(r.text, 100000), ...(r.b === true && { b: true }), ...(r.i === true && { i: true }), ...(r.u === true && { u: true }) })),
      ...(e.dual === true && { dual: true }), ...(str(e.sceneNumber, 12) && { sceneNumber: str(e.sceneNumber, 12) }), ...(e.breakBefore === true && { breakBefore: true }),
    }
  })
  const extra = Array.isArray(p.extra) ? p.extra.filter((x): x is [string, string] => Array.isArray(x) && typeof x[0] === 'string' && !!x[0] && typeof x[1] === 'string').slice(0, 20) : []
  const base = newProject()
  return {
    ...base, title: str(p.title, 500) || base.title, author: str(p.author), contact: str(p.contact), draft: str(p.draft), ...(extra.length && { extra }),
    lang: pick(['de', 'en'], p.lang, 'de'), format: pick(['a4', 'letter'], p.format, 'a4'), sceneNumbers: p.sceneNumbers === true, elements,
    shots: table(p.shots, (x) => raws(x, 500).map(readShot).map((s) => { const id = seen.has(s.id) ? uid('s') : s.id; seen.add(id); return { ...s, id } })),
    scenes: table(p.scenes, (x): SceneMeta => { const m = isRaw(x) ? x : {}; return { props: strs(m.props), extras: strs(m.extras), silent: strs(m.silent), ...(str(m.synopsis) && { synopsis: str(m.synopsis) }) } }),
    cast: table(p.cast, (x): CastEntry => {
      const c = isRaw(x) ? x : {}
      return { ...(str(c.voice, 300) && { voice: str(c.voice, 300) }), ...(HAIR.includes(c.hair as never) && { hair: c.hair as CastEntry['hair'] }), ...([0, 1, 2, 3].includes(c.tone as number) && { tone: c.tone as CastEntry['tone'] }), ...((c.pitch === 'hoch' || c.pitch === 'tief') && { pitch: c.pitch }), ...(str(c.about, 300) && { about: str(c.about, 300) }), ...(isImage(c.face) && { face: c.face }) }
    }),
  }
}

const englishHeadings = (els: ScriptElement[]) => {
  const heads = els.filter((e) => e.type === 'scene').map((e) => e.runs.map((r) => r.text).join('').toUpperCase())
  const en = heads.filter((h) => /\b(?:DAY|NIGHT|MORNING|EVENING|LATER|CONTINUOUS)\b/.test(h)).length
  return en > heads.length / 2
}

export function importFile(name: string, text: string): Project {
  if (/^\s*\{/.test(text) && text.includes(FILE_KIND)) return readProjectFile(text)
  // Seitenvorschübe aus PDF-Umwandlungen sind Zeilenwechsel, andere Steuerzeichen gehören in kein Skript.
  const clean = text.replace(/\f/g, '\n').replace(/[\u0000-\u0008\u000b\u000e-\u001f\ufffe\uffff]/g, '')
  const fdx = /<FinalDraft[\s>]/.test(clean.slice(0, 2000))
  const s: ParsedScript = fdx ? parseFdx(clean) : parseFountain(clean)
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
