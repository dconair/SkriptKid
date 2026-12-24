/** Bausteine eines Drehbuchs. Reihenfolge = Reihenfolge im Elementwähler. */
export const ELEMENT_TYPES = [
  'scene', 'action', 'character', 'parenthetical', 'dialogue', 'transition', 'shot',
  'centered', 'section', 'synopsis', 'note',
] as const
export type ElementType = (typeof ELEMENT_TYPES)[number]

/** Wird nicht gedruckt und zählt nicht für die Seitenlänge. */
export const NON_PRINTING: ReadonlySet<ElementType> = new Set(['section', 'synopsis', 'note'])
/** Wird in Versalien gesetzt. */
export const UPPERCASE: ReadonlySet<ElementType> = new Set(['scene', 'character', 'transition', 'shot'])

export interface Run { text: string; b?: boolean; i?: boolean; u?: boolean }

export interface ScriptElement {
  id: string
  type: ElementType
  runs: Run[]
  /** Dialog steht neben dem vorherigen (Dual Dialogue). */
  dual?: boolean
  /** Feste Szenennummer, z. B. „12A“. */
  sceneNumber?: string
  /** Erzwungener Seitenumbruch davor (Fountain: ===) */
  breakBefore?: boolean
}

export type Lang = 'de' | 'en'
export type FormatId = 'letter' | 'a4'

export type ShotSize = 'totale' | 'halbtotale' | 'amerikanisch' | 'halbnah' | 'nah' | 'gross' | 'detail'
export type ShotAngle = 'normal' | 'untersicht' | 'aufsicht' | 'vogel' | 'schraeg'
export type ShotMove =
  | 'fest' | 'schwenk-links' | 'schwenk-rechts' | 'neigen-hoch' | 'neigen-runter'
  | 'ranfahrt' | 'rueckfahrt' | 'mitfahrt' | 'handkamera'
export type FigurePose = 'steht' | 'sitzt' | 'geht' | 'liegt'
export type FigureFacing = 'kamera' | 'links' | 'rechts' | 'weg'
export type SetPiece =
  | 'tisch' | 'stuhl' | 'bett' | 'sofa' | 'fenster' | 'tuer' | 'lampe' | 'regal' | 'theke' | 'treppe'
  | 'auto' | 'baum' | 'haeuser' | 'strasse' | 'berge' | 'wasser' | 'laterne' | 'bank'

export interface ShotFigure {
  name: string
  /** 0 = linker, 1 = rechter Bildrand */
  x: number
  facing: FigureFacing
  pose: FigurePose
}

export interface Stroke { d: string; w: number; tone: 'tusche' | 'marker' | 'weiss' }

export interface Shot {
  id: string
  size: ShotSize
  angle: ShotAngle
  move: ShotMove
  figures: ShotFigure[]
  set: SetPiece[]
  exterior: boolean
  night: boolean
  /** Was im Bild passiert. */
  caption: string
  /** Element-IDs aus dem Skript, die dieses Bild zeigt (Action und Dialog). */
  covers: string[]
  /** Feste Dauer in Sekunden; ohne Angabe aus Text und Sprechtempo berechnet. */
  seconds?: number
  /** Eigene Zeichnung über der Skizze. */
  strokes: Stroke[]
  /** Bild (Data-URL) ersetzt die Skizze. */
  image?: string
  /** Das Bild hat die KI gezeichnet. Eigene Bilder überschreibt sie nie. */
  drawn?: boolean
  /** Englische Beschreibung fürs Bildmodell; verfällt, wenn sich das Bild inhaltlich ändert */
  picture?: string
}

export interface CastEntry {
  voice?: string
  /** Aussehen im Storyboard; ohne Angabe aus dem Namen abgeleitet */
  hair?: 'kurz' | 'lang' | 'dutt' | 'locken' | 'kranz' | 'muetze' | 'bart'
  tone?: 0 | 1 | 2 | 3
  /** Stimmlage, falls keine Stimme gewählt ist */
  pitch?: 'hoch' | 'tief'
  /** Aussehen und Art in Worten, Grundlage für gezeichnete Bilder */
  about?: string
  /** Gezeichnetes Figurenbild (Data-URL) als Vorlage, damit die Person überall gleich aussieht */
  face?: string
}

export interface SceneMeta {
  props: string[]
  extras: string[]
  /** Personen ohne Dialog, die trotzdem in der Szene sind. */
  silent: string[]
  synopsis?: string
}

export interface Project {
  id: string
  title: string
  author: string
  contact: string
  draft: string
  /** Weitere Felder des Titelblatts aus Fountain (Credit, Source …), bleiben beim Export erhalten */
  extra?: [string, string][]
  lang: Lang
  format: FormatId
  sceneNumbers: boolean
  elements: ScriptElement[]
  /** Schlüssel: ID der Szenenüberschrift */
  shots: Record<string, Shot[]>
  scenes: Record<string, SceneMeta>
  cast: Record<string, CastEntry>
  sample?: boolean
  updatedAt: number
}

export const textOf = (el: Pick<ScriptElement, 'runs'>): string => el.runs.map((r) => r.text).join('')

let counter = 0
/** Kurze, kollisionsarme ID ohne Abhängigkeit. */
export function uid(prefix = 'e'): string {
  counter = (counter + 1) % 46656
  return prefix + Date.now().toString(36) + counter.toString(36).padStart(3, '0') + Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')
}

export function el(type: ElementType, text: string, extra: Partial<ScriptElement> = {}): ScriptElement {
  return { id: uid(), type, runs: text ? [{ text }] : [], ...extra }
}
