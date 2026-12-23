import type { ElementType, FormatId, Lang } from './types'

/** Raster: Courier 12 pt = 10 Zeichen pro Zoll, 6 Zeilen pro Zoll. Angaben in Punkt (1/72 Zoll). */
export const CHAR_PT = 7.2
export const LINE_PT = 12

export interface BlockSpec {
  /** Einzug ab Textrand in Zeichen */
  indent: number
  /** Spaltenbreite in Zeichen */
  width: number
  /** Leerzeilen davor */
  before: number
  align?: 'left' | 'right' | 'center'
}

export interface FormatSpec {
  id: FormatId
  label: string
  detail: string
  pageW: number
  pageH: number
  /** linker Textrand */
  left: number
  /** Oberkante der ersten Textzeile */
  top: number
  /** Oberkante der Zeile mit der Seitenzahl */
  numberTop: number
  /** Szenennummern stehen außerhalb des Satzspiegels: links rechtsbündig bis hier, rechts ab hier (Punkt) */
  numberLeft: number
  numberRight: number
  /** Textzeilen pro Seite */
  rows: number
  /** Zeichen pro Zeile (Action) */
  cols: number
  blocks: Record<ElementType, BlockSpec>
}

const CM = 72 / 2.54
const ROWS = 54
const COLS = 60
const full = { indent: 0, width: COLS }

/**
 * Einzüge aus echten Final-Draft-Dateien (Ränder 1,5" links, 1" rechts):
 * Dialog 2,5–6,0", Klammer 3,0–5,5", Figur ab 3,5" (ab Blattkante gemessen).
 */
const BLOCKS: Record<ElementType, BlockSpec> = {
  scene: { ...full, before: 2 },
  action: { ...full, before: 1 },
  character: { indent: 20, width: 37, before: 1 },
  parenthetical: { indent: 15, width: 25, before: 0 },
  dialogue: { indent: 10, width: 35, before: 0 },
  transition: { ...full, before: 1, align: 'right' },
  shot: { ...full, before: 1 },
  centered: { ...full, before: 1, align: 'center' },
  section: { ...full, before: 1 },
  synopsis: { ...full, before: 1 },
  note: { ...full, before: 1 },
}

/**
 * Beide Formate nutzen dasselbe Raster (60 Zeichen × 54 Zeilen) und brechen deshalb
 * an denselben Stellen um: Seitenzahl und Minutenschätzung bleiben beim Wechsel gleich.
 * Zeile 55 ist nur für (MEHR) reserviert.
 */
export const FORMATS: Record<FormatId, FormatSpec> = {
  letter: {
    id: 'letter', label: 'US Letter', detail: '8,5 × 11 Zoll, internationaler Standard',
    pageW: 612, pageH: 792, left: 108, top: 72, numberTop: 36, numberLeft: 90, numberRight: 550.8,
    rows: ROWS, cols: COLS, blocks: BLOCKS,
  },
  // Ränder nach deutscher Praxis (Lazi-Akademie links 3,8 cm, Beitinger oben 3,1 cm).
  a4: {
    id: 'a4', label: 'DIN A4', detail: '210 × 297 mm, deutsche Praxis',
    pageW: 595.28, pageH: 841.89, left: 108, top: 3.1 * CM, numberTop: 2.1 * CM, numberLeft: 90, numberRight: 550.8,
    rows: ROWS, cols: COLS, blocks: BLOCKS,
  },
}

export const MORE: Record<Lang, string> = { de: '(MEHR)', en: '(MORE)' }
export const CONTD: Record<Lang, string> = { de: '(FORTS.)', en: "(CONT'D)" }
