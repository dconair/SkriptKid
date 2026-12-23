import type { CastEntry, SetPiece, Shot, ShotFigure, ShotSize } from './types'

/**
 * Zeichnet eine Storyboard-Skizze aus den Angaben eines Bildes: Tuschelinie,
 * graue Markerflächen, Kamerabewegung in Rotstift. Rein rechnerisch, damit sie
 * offline, kostenlos und bei jedem Aufruf gleich aussieht.
 */
export const FRAME = { w: 640, h: 360 }

export type Hair = NonNullable<CastEntry['hair']>
export const HAIR: Hair[] = ['kurz', 'lang', 'dutt', 'locken', 'kranz', 'muetze', 'bart']
export interface Look { hair: Hair; tone: 0 | 1 | 2 | 3 }

const INK = '#161616'
const FAR = '#8c8c8a'
const RED = '#d2341f'
const PAPER = '#ffffff'
const TONES = ['#ffffff', '#d3d3d1', '#a3a3a1', '#5c5c5b'] as const

export function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  h ^= h >>> 13
  h = Math.imul(h, 1540483477)
  return (h ^ (h >>> 15)) >>> 0
}

/** Jede Figur sieht in allen Bildern gleich aus, abgeleitet aus dem Namen. */
export function lookOf(name: string): Look {
  const h = hash(name.toUpperCase())
  return { hair: HAIR[h % HAIR.length]!, tone: ((h >>> 5) % 4) as Look['tone'] }
}

/** Pixel je Kopfhöhe und Oberkante des Kopfes; Totale und Halbtotale stehen auf dem Boden. */
const SCALE: Record<ShotSize, { head: number; top: number; floor?: number }> = {
  totale: { head: 20, top: 0, floor: 306 },
  halbtotale: { head: 39, top: 0, floor: 334 },
  amerikanisch: { head: 58, top: 34 },
  halbnah: { head: 84, top: 36 },
  nah: { head: 122, top: 34 },
  gross: { head: 214, top: 26 },
  detail: { head: 560, top: -120 },
}

const f = (n: number) => (Math.round(n * 10) / 10).toString()

class Pen {
  out: string[] = []
  private seed: number
  constructor(seed: number) { this.seed = seed || 1 }
  rnd() { this.seed = (Math.imul(this.seed, 48271) >>> 0) % 2147483647 || 1; return this.seed / 2147483647 }
  j(a: number) { return (this.rnd() - 0.5) * 2 * a }
  raw(s: string) { this.out.push(s) }

  /** Weiche Linie durch Punkte (Catmull-Rom), mit leichtem Zittern der Hand. */
  curve(pts: [number, number][], closed = false, shake = 0.7): string {
    const p = pts.map(([x, y]) => [x + this.j(shake), y + this.j(shake)] as [number, number])
    const at = (i: number) => (closed ? p[(i + p.length) % p.length]! : p[Math.max(0, Math.min(p.length - 1, i))]!)
    let d = `M${f(p[0]![0])} ${f(p[0]![1])}`
    for (let i = 0; i < (closed ? p.length : p.length - 1); i++) {
      const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
      d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}`
    }
    return d + (closed ? 'Z' : '')
  }
  /** Gerade Linienzüge mit minimal überstehenden Ecken */
  poly(pts: [number, number][], closed = false, shake = 0.8): string {
    return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x + this.j(shake))} ${f(y + this.j(shake))}`).join('') + (closed ? 'Z' : '')
  }
  path(d: string, o: { fill?: string; stroke?: string; w?: number; op?: number } = {}) {
    const { fill = 'none', stroke = INK, w = 2, op } = o
    this.raw(`<path d="${d}" fill="${fill}"${stroke === 'none' ? '' : ` stroke="${stroke}" stroke-width="${f(w)}"`}${op ? ` opacity="${op}"` : ''}/>`)
  }
  line(x1: number, y1: number, x2: number, y2: number, stroke = INK, w = 2) {
    const mx = (x1 + x2) / 2 + this.j(1.2), my = (y1 + y2) / 2 + this.j(1.2)
    this.raw(`<path d="M${f(x1)} ${f(y1)}Q${f(mx)} ${f(my)} ${f(x2)} ${f(y2)}" fill="none" stroke="${stroke}" stroke-width="${f(w)}"/>`)
  }
  /** Markerfläche: ruhige Kante, innen ein paar Strichansätze */
  marker(x: number, y: number, w: number, h: number, tone: string) {
    this.path(this.poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true, 1.5), { fill: tone, stroke: 'none' })
    const n = Math.min(5, Math.floor(h / 48))
    for (let i = 0; i < n; i++) {
      const sy = y + (h * (i + 0.5)) / n + this.j(8), sx = x + this.rnd() * w * 0.4
      this.line(sx, sy, sx + w * (0.25 + this.rnd() * 0.3), sy + this.j(3), 'rgba(0,0,0,.055)', 9)
    }
  }
}

/** Gliedmaße: breite Tuschelinie, darauf die Füllung. So bleiben Gelenke sauber verbunden. */
function limb(p: Pen, pts: [number, number][], width: number, fill: string, ink: number) {
  const d = p.curve(pts, false, 0.3)
  p.raw(`<path d="${d}" fill="none" stroke="${INK}" stroke-width="${f(width + ink * 2)}" stroke-linecap="round" stroke-linejoin="round"/>`)
  p.raw(`<path d="${d}" fill="none" stroke="${fill}" stroke-width="${f(width)}" stroke-linecap="round" stroke-linejoin="round"/>`)
}

function hairShape(p: Pen, hair: Hair, x: (v: number) => number, y: (v: number) => number, dir: number, back: boolean, ink: number, front: boolean) {
  const dark = hair === 'kranz' ? '#c9c9c7' : '#2b2b2b'
  const s = (pts: [number, number][]) => pts.map(([a, b]) => [x(a), y(b)] as [number, number])
  // `front` = über dem Gesicht, sonst dahinter
  if (!front) {
    if (hair === 'lang') p.path(p.curve(s([[-0.44, 0.35], [-0.3, -0.06], [0.3, -0.06], [0.44, 0.35], [0.5, 1.25], [0.3, 1.4], [-0.3, 1.4], [-0.5, 1.25]]), true), { fill: dark, w: ink })
    if (hair === 'dutt') p.path(p.curve(s([[-0.2 - dir * 0.18, -0.12], [-dir * 0.18, -0.32], [0.2 - dir * 0.18, -0.12], [-dir * 0.18, 0.06]]), true), { fill: dark, w: ink })
    if (hair === 'locken') p.path(p.curve(s([[-0.5, 0.55], [-0.6, 0.2], [-0.42, -0.08], [-0.1, -0.18], [0.24, -0.16], [0.52, 0], [0.6, 0.3], [0.48, 0.62]]), true, 2), { fill: dark, w: ink })
    return
  }
  if (back) {
    const fill = hair === 'muetze' ? '#a3a3a1' : dark
    if (hair === 'kranz') p.path(p.curve(s([[-0.38, 0.42], [-0.3, 0.78], [0.3, 0.78], [0.38, 0.42], [0, 0.55]]), true), { fill, w: ink })
    else p.path(p.curve(s([[-0.4, 0.55], [-0.38, 0.14], [0, -0.05], [0.38, 0.14], [0.4, 0.55], [0.2, 0.86], [-0.2, 0.86]]), true), { fill, w: ink })
    return
  }
  const d = dir * 0.12
  switch (hair) {
    case 'muetze':
      p.path(p.curve(s([[-0.4, 0.3], [-0.34, 0], [0, -0.12], [0.34, 0], [0.4, 0.3]]), true), { fill: '#a3a3a1', w: ink })
      p.path(p.poly(s([[-0.42, 0.22], [0.42, 0.22], [0.42, 0.36], [-0.42, 0.36]]), true), { fill: '#d3d3d1', w: ink })
      break
    case 'kranz':
      p.path(p.curve(s([[-0.37, 0.36], [-0.42, 0.52], [-0.36, 0.7], [-0.31, 0.5]]), true), { fill: dark, w: ink })
      if (dir <= 0) p.path(p.curve(s([[0.37, 0.36], [0.42, 0.52], [0.36, 0.7], [0.31, 0.5]]), true), { fill: dark, w: ink })
      break
    default:
      p.path(p.curve(s([[-0.4, 0.48], [-0.4, 0.14], [-0.12, -0.06], [0.2, -0.05], [0.4, 0.16], [0.4, 0.46], [0.3 + d * 0.5, 0.26], [0.02 + d, 0.2], [-0.28 + d * 0.5, 0.28]]), true), { fill: dark, w: ink })
  }
  if (hair === 'bart') {
    p.path(p.curve(s([[-0.34, 0.6], [-0.2 + d, 0.74], [0.2 + d, 0.74], [0.34, 0.6], [0.26, 0.92], [0, 1.03], [-0.26, 0.92]]), true), { fill: dark, w: ink })
    p.path(p.curve(s([[-0.09 + d * 1.3, 0.82], [0.09 + d * 1.3, 0.82]])), { stroke: PAPER, w: ink })
  }
}

interface Pose { shoulder: number; arms: [number, number][][]; legs: [number, number][][]; torso: [number, number][] }

function poseOf(fig: ShotFigure, side: number): Pose {
  const prof = side !== 0
  const w = prof ? 0.58 : 0.86
  const torso: [number, number][] = prof
    ? [[-0.42, 1.34], [-0.1, 1.14], [0.3, 1.2], [0.48, 1.7], [0.44, 2.7], [0.48, 3.75], [-0.5, 3.75], [-0.46, 2.6]]
    : [[-0.86, 1.42], [-0.4, 1.16], [0.4, 1.16], [0.86, 1.42], [0.68, 2.6], [0.72, 3.75], [-0.72, 3.75], [-0.68, 2.6]]
  const m = (pts: [number, number][]) => pts.map(([a, b]) => [side < 0 ? -a : a, b] as [number, number])
  let arms: [number, number][][]
  let legs: [number, number][][]
  if (fig.pose === 'sitzt') {
    arms = prof ? [[[0, 1.55], [0.25, 2.6], [1.15, 3.05]]] : [[[-0.84, 1.6], [-1, 2.6], [-0.42, 3.3]], [[0.84, 1.6], [1, 2.6], [0.42, 3.3]]]
    legs = prof ? [[[0, 3.6], [1.55, 3.55], [1.6, 5.35]], [[0, 3.7], [1.35, 3.75], [1.3, 5.4]]] : [[[-0.4, 3.7], [-0.58, 4.05], [-0.52, 5.5]], [[0.4, 3.7], [0.58, 4.05], [0.52, 5.5]]]
  } else if (fig.pose === 'geht') {
    arms = prof ? [[[0, 1.55], [-0.6, 2.5], [-0.3, 3.4]], [[0.05, 1.55], [0.55, 2.4], [1.1, 3]]] : [[[-0.84, 1.6], [-1.05, 2.6], [-0.8, 3.4]], [[0.84, 1.6], [1.1, 2.5], [0.95, 3.6]]]
    legs = prof ? [[[0, 3.7], [-0.4, 5.3], [-1.15, 6.9]], [[0, 3.7], [0.7, 5.2], [0.85, 7.2]]] : [[[-0.34, 3.7], [-0.42, 5.4], [-0.5, 7.2]], [[0.34, 3.7], [0.3, 5.2], [0.18, 6.8]]]
  } else {
    arms = prof ? [[[0, 1.6], [-0.05, 2.65], [0.2, 3.7]]] : [[[-0.84, 1.6], [-1.02, 2.7], [-0.92, 3.8]], [[0.84, 1.6], [1.02, 2.7], [0.92, 3.8]]]
    legs = prof ? [[[-0.1, 3.7], [-0.12, 5.4], [-0.18, 7.2]], [[0.12, 3.7], [0.2, 5.4], [0.12, 7.2]]] : [[[-0.36, 3.7], [-0.4, 5.4], [-0.44, 7.2]], [[0.36, 3.7], [0.4, 5.4], [0.44, 7.2]]]
  }
  return { shoulder: w, torso: m(torso), arms: arms.map(m), legs: legs.map(m) }
}

function face(p: Pen, x: (v: number) => number, y: (v: number) => number, dir: number, H: number, ink: number) {
  const d = dir * 0.13
  if (H < 34) {
    // Klein: nur das Konstruktionskreuz andeuten
    p.line(x(-0.26 + d * 1.6), y(0.5), x(0.26 + d * 1.6), y(0.5), INK, Math.max(1, ink * 0.6))
    return
  }
  const eye = (cx: number, narrow: number) => {
    const e = 0.095 * narrow
    p.path(p.curve([[x(cx - e), y(0.5)], [x(cx), y(0.465)], [x(cx + e), y(0.5)]], false, H / 400), { w: ink * 1.15 })
    if (H > 70) {
      p.raw(`<circle cx="${f(x(cx + d * 0.18))}" cy="${f(y(0.5))}" r="${f(H * 0.03)}" fill="${INK}"/>`)
      p.path(p.curve([[x(cx - e), y(0.515)], [x(cx), y(0.54)], [x(cx + e), y(0.515)]], false, H / 400), { w: ink * 0.6 })
    } else p.raw(`<circle cx="${f(x(cx))}" cy="${f(y(0.5))}" r="${f(Math.max(1.4, H * 0.03))}" fill="${INK}"/>`)
    p.path(p.curve([[x(cx - e * 1.25), y(0.405)], [x(cx + e * 0.1), y(0.375)], [x(cx + e * 1.25), y(0.4)]], false, H / 300), { w: ink * 1.7 })
  }
  eye(-0.16 + d, dir < 0 ? 0.75 : 1)
  eye(0.16 + d, dir > 0 ? 0.75 : 1)
  const n = d * 1.5
  p.path(p.curve([[x(n - 0.01 + dir * 0.02), y(0.5)], [x(n + 0.03 + dir * 0.05), y(0.64)], [x(n - 0.02 + dir * 0.01), y(0.665)]], false, H / 500), { w: ink * 0.9 })
  p.path(p.curve([[x(-0.11 + d * 1.2), y(0.79)], [x(d * 1.2), y(0.805)], [x(0.11 + d * 1.2), y(0.785)]], false, H / 400), { w: ink * 1.1 })
}

function drawFigure(p: Pen, fig: ShotFigure, size: ShotSize, tilt: number, look: Look) {
  const { head: H, top, floor } = SCALE[size]
  const cx = fig.x * FRAME.w
  const side = fig.facing === 'links' ? -1 : fig.facing === 'rechts' ? 1 : 0
  const back = fig.facing === 'weg'
  const tall = fig.pose === 'sitzt' ? 5.6 : 7.45
  const y0 = floor !== undefined ? floor - tall * H : top + (fig.pose === 'sitzt' && size !== 'gross' && size !== 'detail' ? H * 0.25 : 0) + tilt * H * 0.1
  const x = (v: number) => cx + v * H
  const y = (v: number) => y0 + v * H
  const ink = Math.max(1.3, Math.min(3.4, 1.1 + H / 75))
  const cloth = TONES[look.tone]
  const pants = look.tone === 3 ? TONES[2] : TONES[3]
  const pose = poseOf(fig, side)
  const m = (pts: [number, number][]) => pts.map(([a, b]) => [x(a), y(b)] as [number, number])

  if (fig.pose === 'liegt') p.raw(`<g transform="rotate(${side < 0 ? 90 : -90} ${f(cx)} ${f((floor ?? 300) - H * 0.7)}) translate(0 ${f(H * 2.9)})">`)
  if (floor !== undefined && fig.pose !== 'liegt') p.raw(`<ellipse cx="${f(cx)}" cy="${f(floor)}" rx="${f(H * 1.7)}" ry="${f(H * 0.28)}" fill="#000" opacity=".22"/>`)

  if (size === 'totale' || size === 'halbtotale' || size === 'amerikanisch') {
    pose.legs.forEach((l) => {
      limb(p, m(l), H * 0.46, pants, ink)
      const [fx, fy] = l[l.length - 1]!
      p.path(p.curve(m([[fx - 0.2, fy + 0.02], [fx + (side || 0) * 0.35, fy - 0.08], [fx + 0.24 + side * 0.32, fy + 0.2], [fx - 0.24 + side * 0.1, fy + 0.22]]), true, 0.3), { fill: INK, w: ink * 0.6 })
    })
  }
  if (side !== 0 && pose.arms.length > 1) limb(p, m(pose.arms[0]!), H * 0.32, cloth, ink)
  hairShape(p, look.hair, x, y, side, back, ink, false)
  p.path(p.poly(m([[-0.17, 0.8], [0.17, 0.8], [0.2, 1.3], [-0.2, 1.3]]), true, 0.4), { fill: PAPER, w: ink })
  p.path(p.curve(m(pose.torso), true, H / 160), { fill: cloth, w: ink })
  if (H > 30) {
    // Schattenseite mit Marker, Kragen und Knopfleiste
    const s = side < 0 ? 1 : -1
    p.path(p.curve(m([[0.72 * s * pose.shoulder, 1.4], [0.46 * s * pose.shoulder, 2.2], [0.52 * s * pose.shoulder, 3.6], [0.8 * s * pose.shoulder, 3.6], [0.84 * s * pose.shoulder, 2.4]]), true), { fill: '#000', stroke: 'none', op: 0.16 })
    if (!back) p.path(p.curve(m([[-0.24, 1.17], [side * 0.14, 1.52], [0.24, 1.17]]), false, 0.5), { fill: PAPER, w: ink })
    if (!back && !side) p.line(x(0), y(1.5), x(0.02), y(3.7), INK, ink * 0.6)
  }
  const front = side !== 0 ? [pose.arms[pose.arms.length - 1]!] : pose.arms
  front.forEach((a) => {
    limb(p, m(a), H * 0.34, cloth, ink)
    const [hx, hy] = a[a.length - 1]!
    p.raw(`<ellipse cx="${f(x(hx))}" cy="${f(y(hy + 0.12))}" rx="${f(H * 0.17)}" ry="${f(H * 0.21)}" fill="${PAPER}" stroke="${INK}" stroke-width="${f(ink)}"/>`)
  })

  // Kopf: Eiform, im Halbprofil mit leichter Stirn-Nase-Kinn-Kante
  const q = side
  p.path(p.curve(m([[0, 0], [0.3, 0.1], [0.38 + (q > 0 ? 0.01 : 0), 0.42], [0.33 + (q > 0 ? 0.04 : 0), 0.7], [0.14 + q * 0.06, 0.96], [-0.14 + q * 0.06, 0.96], [-0.33 - (q < 0 ? 0.04 : 0), 0.7], [-0.38, 0.42], [-0.3, 0.1]]), true, H / 200), { fill: PAPER, w: ink })
  if (q !== 0 && H > 34) p.path(p.curve(m([[-q * 0.1, 0.46], [-q * 0.2, 0.44], [-q * 0.21, 0.58], [-q * 0.12, 0.66]]), false, 0.3), { w: ink * 0.9 })
  if (H > 60 && !back) {
    const s = q < 0 ? 1 : -1
    p.path(p.curve(m([[0.36 * s, 0.4], [0.22 * s, 0.62], [0.12 * s, 0.94], [0.3 * s, 0.74]]), true), { fill: '#000', stroke: 'none', op: 0.13 })
  }
  if (!back) face(p, x, y, side, H, ink)
  hairShape(p, look.hair, x, y, side, back, ink, true)
  if (fig.pose === 'liegt') p.raw('</g>')
}

/** Vogelperspektive: Figuren von oben als Schultern und Kopf */
function drawTopFigure(p: Pen, fig: ShotFigure, i: number, look: Look) {
  const cx = fig.x * FRAME.w, cy = 170 + (i % 2) * 50
  const turn = { kamera: 180, weg: 0, links: 90, rechts: -90 }[fig.facing]
  p.raw(`<g transform="rotate(${turn} ${f(cx)} ${f(cy)})"><ellipse cx="${f(cx)}" cy="${f(cy + 6)}" rx="50" ry="25" fill="#000" opacity=".2"/>`)
  p.path(p.curve([[cx - 46, cy], [cx - 24, cy - 17], [cx + 24, cy - 17], [cx + 46, cy], [cx + 24, cy + 18], [cx - 24, cy + 18]], true), { fill: TONES[look.tone], w: 2 })
  p.raw(`<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="16" ry="19" fill="${look.hair === 'kranz' ? PAPER : '#2b2b2b'}" stroke="${INK}" stroke-width="2"/>`)
  p.path(p.poly([[cx - 5, cy - 20], [cx, cy - 27], [cx + 5, cy - 20]]), { w: 2 })
  p.raw('</g>')
}

type Draw = (p: Pen, x: number, y: number, u: number, c: string, w: number, night: boolean) => void
/** Kulisse. `u` = Pixel je Kopfhöhe (≈ 23 cm), `y` = Bodenlinie. */
const PIECES: Record<SetPiece, Draw> = {
  tisch: (p, x, y, u, c, w) => {
    p.path(p.poly([[x - 3 * u, y - 3.2 * u], [x + 3 * u, y - 3.2 * u], [x + 3.5 * u, y - 2.7 * u], [x - 3.5 * u, y - 2.7 * u]], true), { fill: '#d3d3d1', stroke: c, w })
    for (const s of [-1, 1]) { p.line(x + s * 3.2 * u, y - 2.7 * u, x + s * 3.1 * u, y, c, w); p.line(x + s * 2.5 * u, y - 2.7 * u, x + s * 2.4 * u, y - 0.5 * u, c, w) }
  },
  stuhl: (p, x, y, u, c, w) => {
    p.path(p.poly([[x - 0.8 * u, y - 4 * u], [x + 0.8 * u, y - 4 * u], [x + 0.8 * u, y - 2 * u], [x - 0.8 * u, y - 2 * u]], true), { fill: '#d3d3d1', stroke: c, w })
    p.path(p.poly([[x - 0.9 * u, y - 2 * u], [x + 0.9 * u, y - 2 * u], [x + 1.1 * u, y - 1.6 * u], [x - 1.1 * u, y - 1.6 * u]], true), { fill: PAPER, stroke: c, w })
    for (const s of [-1, 1]) p.line(x + s * u, y - 1.6 * u, x + s * u, y, c, w)
  },
  bett: (p, x, y, u, c, w) => {
    p.path(p.poly([[x - 4.4 * u, y - 4 * u], [x - 3.9 * u, y - 4 * u], [x - 3.9 * u, y], [x - 4.4 * u, y]], true), { fill: '#a3a3a1', stroke: c, w })
    p.path(p.poly([[x - 3.9 * u, y - 2.2 * u], [x + 4.4 * u, y - 2.2 * u], [x + 4.4 * u, y - 0.6 * u], [x - 3.9 * u, y - 0.6 * u]], true), { fill: PAPER, stroke: c, w })
    p.path(p.curve([[x - 3.7 * u, y - 2.2 * u], [x - 3.4 * u, y - 2.9 * u], [x - 2 * u, y - 2.8 * u], [x - 1.8 * u, y - 2.2 * u]]), { fill: '#d3d3d1', stroke: c, w })
  },
  sofa: (p, x, y, u, c, w) => {
    p.path(p.curve([[x - 3.8 * u, y - 0.4 * u], [x - 3.8 * u, y - 3.4 * u], [x, y - 3.7 * u], [x + 3.8 * u, y - 3.4 * u], [x + 3.8 * u, y - 0.4 * u]], true), { fill: '#d3d3d1', stroke: c, w })
    p.path(p.poly([[x - 3 * u, y - 1.9 * u], [x + 3 * u, y - 1.9 * u], [x + 3 * u, y - 0.8 * u], [x - 3 * u, y - 0.8 * u]], true), { fill: PAPER, stroke: c, w })
    p.line(x, y - 1.9 * u, x, y - 0.8 * u, c, w)
  },
  fenster: (p, x, y, u, c, w, night) => {
    const t = y - 8.6 * u
    p.path(p.poly([[x - 2.6 * u, t], [x + 2.6 * u, t], [x + 2.6 * u, t + 4.6 * u], [x - 2.6 * u, t + 4.6 * u]], true), { fill: night ? '#4a4a49' : PAPER, stroke: c, w: w * 1.3 })
    p.line(x, t, x, t + 4.6 * u, night ? PAPER : c, w); p.line(x - 2.6 * u, t + 2.2 * u, x + 2.6 * u, t + 2.2 * u, night ? PAPER : c, w)
    p.path(p.poly([[x - 3 * u, t + 4.6 * u], [x + 3 * u, t + 4.6 * u]]), { stroke: c, w: w * 2 })
  },
  tuer: (p, x, y, u, c, w) => {
    p.path(p.poly([[x - 1.95 * u, y - 8.8 * u], [x + 1.95 * u, y - 8.8 * u], [x + 1.95 * u, y], [x - 1.95 * u, y]], true), { fill: '#e6e6e4', stroke: c, w: w * 1.3 })
    p.raw(`<circle cx="${f(x + 1.4 * u)}" cy="${f(y - 4.2 * u)}" r="${f(Math.max(1.5, u * 0.16))}" fill="${c}"/>`)
  },
  lampe: (p, x, y, u, c, w, night) => {
    if (night) p.path(p.poly([[x - 0.9 * u, y - 6.4 * u], [x + 0.9 * u, y - 6.4 * u], [x + 3.4 * u, y], [x - 3.4 * u, y]], true), { fill: PAPER, stroke: 'none', op: 0.4 })
    p.line(x, y - 6.4 * u, x, y, c, w * 1.3); p.line(x - 0.9 * u, y, x + 0.9 * u, y, c, w * 1.3)
    p.path(p.poly([[x - 0.6 * u, y - 8 * u], [x + 0.6 * u, y - 8 * u], [x + 1.2 * u, y - 6.3 * u], [x - 1.2 * u, y - 6.3 * u]], true), { fill: PAPER, stroke: c, w })
  },
  regal: (p, x, y, u, c, w) => {
    p.path(p.poly([[x - 2.6 * u, y - 8.4 * u], [x + 2.6 * u, y - 8.4 * u], [x + 2.6 * u, y], [x - 2.6 * u, y]], true), { fill: '#e6e6e4', stroke: c, w })
    for (let r = 1; r < 4; r++) {
      const ry = y - 8.4 * u + r * 2.1 * u
      p.line(x - 2.6 * u, ry, x + 2.6 * u, ry, c, w)
      let bx = x - 2.4 * u
      while (bx < x + 1.8 * u) { const bw = (0.25 + p.rnd() * 0.3) * u; const bh = (1 + p.rnd() * 0.7) * u; p.path(p.poly([[bx, ry - bh], [bx + bw, ry - bh], [bx + bw, ry], [bx, ry]], true, 0.3), { fill: p.rnd() > 0.5 ? '#a3a3a1' : PAPER, stroke: c, w: w * 0.7 }); bx += bw + p.rnd() * 0.3 * u }
    }
  },
  theke: (p, x, y, u, c, w) => {
    p.path(p.poly([[x - 5.5 * u, y - 4.7 * u], [x + 5.5 * u, y - 4.7 * u], [x + 5.5 * u, y - 4.2 * u], [x - 5.5 * u, y - 4.2 * u]], true), { fill: '#a3a3a1', stroke: c, w })
    p.path(p.poly([[x - 5.1 * u, y - 4.2 * u], [x + 5.1 * u, y - 4.2 * u], [x + 5.1 * u, y], [x - 5.1 * u, y]], true), { fill: '#e6e6e4', stroke: c, w })
    for (let k = -4; k <= 4; k += 2) p.line(x + k * u, y - 4.2 * u, x + k * u, y, c, w * 0.6)
  },
  treppe: (p, x, y, u, c, w) => {
    const pts: [number, number][] = [[x - 3 * u, y]]
    for (let k = 0; k < 7; k++) { pts.push([x - 3 * u + k * u, y - (k + 1) * 0.8 * u], [x - 3 * u + (k + 1) * u, y - (k + 1) * 0.8 * u]) }
    pts.push([x + 4 * u, y])
    p.path(p.poly(pts, true, 0.4), { fill: '#e6e6e4', stroke: c, w })
  },
  auto: (p, x, y, u, c, w) => {
    p.path(p.curve([[x - 8 * u, y - 1 * u], [x - 8.2 * u, y - 2.8 * u], [x - 4.6 * u, y - 3.5 * u], [x - 2.8 * u, y - 5.7 * u], [x + 2.6 * u, y - 5.8 * u], [x + 5 * u, y - 3.6 * u], [x + 8.2 * u, y - 3 * u], [x + 8.2 * u, y - 1 * u]], true), { fill: '#d3d3d1', stroke: c, w: w * 1.2 })
    p.path(p.poly([[x - 3.7 * u, y - 3.6 * u], [x - 2.3 * u, y - 5.2 * u], [x - 0.2 * u, y - 5.3 * u], [x - 0.2 * u, y - 3.6 * u]], true), { fill: PAPER, stroke: c, w })
    p.path(p.poly([[x + 0.3 * u, y - 5.3 * u], [x + 2.3 * u, y - 5.2 * u], [x + 4 * u, y - 3.6 * u], [x + 0.3 * u, y - 3.6 * u]], true), { fill: PAPER, stroke: c, w })
    for (const s of [-4.9, 4.9]) p.raw(`<circle cx="${f(x + s * u)}" cy="${f(y - 1.2 * u)}" r="${f(1.35 * u)}" fill="#5c5c5b" stroke="${c}" stroke-width="${f(w)}"/><circle cx="${f(x + s * u)}" cy="${f(y - 1.2 * u)}" r="${f(0.6 * u)}" fill="${PAPER}"/>`)
  },
  baum: (p, x, y, u, c, w) => {
    p.path(p.poly([[x - 0.5 * u, y], [x - 0.35 * u, y - 7 * u], [x + 0.35 * u, y - 7 * u], [x + 0.6 * u, y]], true), { fill: '#a3a3a1', stroke: c, w })
    p.path(p.curve([[x - 3.6 * u, y - 7 * u], [x - 4 * u, y - 10 * u], [x - 1.8 * u, y - 13 * u], [x + 1.4 * u, y - 13.4 * u], [x + 3.9 * u, y - 10.8 * u], [x + 3.6 * u, y - 7.4 * u], [x + 1 * u, y - 6.2 * u], [x - 1.4 * u, y - 6.3 * u]], true, u * 0.35), { fill: '#d3d3d1', stroke: c, w })
    p.path(p.curve([[x - 1.6 * u, y - 8 * u], [x + 0.4 * u, y - 7.4 * u], [x + 2.4 * u, y - 8.4 * u]]), { stroke: c, w })
  },
  haeuser: (p, _x, y, u, c, w, night) => {
    let hx = -10
    while (hx < 650) {
      const bw = (4 + p.rnd() * 5) * u * 0.9 + 26, bh = (7 + p.rnd() * 7) * u * 0.8 + 30
      const roof = p.rnd() > 0.45 ? bh * 0.22 : 0
      p.path(p.poly([[hx, y], [hx, y - bh], ...(roof ? [[hx + bw / 2, y - bh - roof] as [number, number]] : []), [hx + bw, y - bh], [hx + bw, y]], true), { fill: p.rnd() > 0.5 ? '#d3d3d1' : '#e6e6e4', stroke: c, w })
      for (let wy = y - bh + 12; wy < y - 20; wy += 22) for (let wx = hx + 9; wx < hx + bw - 12; wx += 17) if (p.rnd() > 0.35) p.raw(`<rect x="${f(wx)}" y="${f(wy)}" width="7" height="10" fill="${night && p.rnd() > 0.4 ? PAPER : '#a3a3a1'}"/>`)
      hx += bw + p.rnd() * 8
    }
  },
  strasse: (p, _x, y, u, c, w) => {
    const h = y - 1.2 * u
    p.path(p.poly([[290, h], [350, h], [620, 362], [20, 362]], true), { fill: '#c4c4c2', stroke: c, w })
    for (const [a, b] of [[0.12, 0.22], [0.34, 0.5], [0.66, 0.92]] as const) p.path(p.poly([[320 - 2 - a * 5, h + (360 - h) * a], [320 + 2 + a * 5, h + (360 - h) * a], [320 + 2 + b * 6, h + (360 - h) * b], [320 - 2 - b * 6, h + (360 - h) * b]], true, 0.3), { fill: PAPER, stroke: 'none' })
  },
  berge: (p, _x, y, _u, c, w) => {
    p.path(p.poly([[-10, y], [70, y - 80], [130, y - 40], [230, y - 140], [330, y - 50], [420, y - 110], [520, y - 30], [600, y - 85], [660, y]], true, 3), { fill: '#d3d3d1', stroke: c, w })
    p.path(p.poly([[230, y - 140], [215, y - 95], [240, y - 78], [262, y - 108]], true, 1), { fill: PAPER, stroke: c, w: w * 0.7 })
  },
  wasser: (p, _x, y, _u, _c, _w, night) => {
    p.raw(`<rect x="-20" y="${f(y - 62)}" width="700" height="62" fill="${night ? '#5c5c5b' : '#d3d3d1'}"/>`)
    for (let k = 0; k < 15; k++) { const wx = p.rnd() * 620, wy = y - 56 + p.rnd() * 48, l = 16 + p.rnd() * 44; p.path(p.curve([[wx, wy], [wx + l / 2, wy - 2], [wx + l, wy]]), { stroke: night ? '#b9b9b7' : FAR, w: 1.5 }) }
  },
  laterne: (p, x, y, u, c, w, night) => {
    const t = y - 14 * u
    if (night) p.path(p.poly([[x + 1.3 * u, t + 0.6 * u], [x + 3.1 * u, t + 0.6 * u], [x + 7.2 * u, y + 0.6 * u], [x - 3 * u, y + 0.6 * u]], true, 0), { fill: PAPER, stroke: 'none', op: 0.55 })
    p.path(p.curve([[x, y], [x, t + 1.6 * u], [x + 0.5 * u, t], [x + 2.2 * u, t]]), { stroke: c, w: w * 1.9 })
    p.path(p.poly([[x + 1.2 * u, t], [x + 3.2 * u, t], [x + 3 * u, t + 0.6 * u], [x + 1.4 * u, t + 0.6 * u]], true), { fill: PAPER, stroke: c, w })
  },
  bank: (p, x, y, u, c, w) => {
    p.path(p.poly([[x - 4 * u, y - 3.9 * u], [x + 4 * u, y - 3.9 * u], [x + 4 * u, y - 3.2 * u], [x - 4 * u, y - 3.2 * u]], true), { fill: '#d3d3d1', stroke: c, w })
    p.path(p.poly([[x - 4.2 * u, y - 2.1 * u], [x + 4.2 * u, y - 2.1 * u], [x + 4.4 * u, y - 1.6 * u], [x - 4.4 * u, y - 1.6 * u]], true), { fill: '#e6e6e4', stroke: c, w })
    for (const s of [-1, 1]) p.line(x + s * 3.5 * u, y - 3.9 * u, x + s * 3.5 * u, y, c, w * 1.3)
  },
}
const WIDE = new Set<SetPiece>(['haeuser', 'berge', 'wasser', 'strasse'])
const WALL = new Set<SetPiece>(['fenster', 'tuer', 'regal'])

function background(p: Pen, shot: Shot, horizon: number) {
  const { night, exterior } = shot
  const close = shot.size === 'nah' || shot.size === 'gross' || shot.size === 'detail'
  const wall = night ? '#8a8a88' : '#f1f1ef'
  const ground = night ? '#a9a9a7' : '#e2e2e0'
  p.raw(`<rect x="-60" y="-60" width="760" height="480" fill="${exterior ? (night ? '#4a4a49' : '#fbfbfa') : wall}"/>`)
  if (exterior) {
    if (!close) p.raw(`<rect x="-60" y="${f(horizon)}" width="760" height="${f(420 - horizon)}" fill="${ground}"/>`)
    if (night) p.marker(-30, -30, 710, close ? 430 : horizon + 30, '#474746')
    if (!night && !close) p.path(p.curve([[60, 52], [110, 40], [150, 50], [200, 42]]), { stroke: FAR, w: 1.6 })
    if (!close) p.line(-20, horizon, 660, horizon, night ? '#2b2b2b' : FAR, 1.8)
    return
  }
  if (close) {
    p.marker(420, -10, 240, 390, night ? '#7d7d7b' : '#e4e4e2')
    return
  }
  // Raum: Rückwand mit Fluchtlinien zu den Ecken
  const l = 92, r = 548, t = Math.max(12, horizon - 226)
  p.raw(`<path d="M-60 420L${l} ${f(horizon)}L${r} ${f(horizon)}L700 420Z" fill="${ground}"/>`)
  const c = night ? '#2b2b2b' : FAR
  p.path(`M${l} ${f(t)}L${r} ${f(t)}L${r} ${f(horizon)}L${l} ${f(horizon)}Z`, { stroke: c, w: 1.8 })
  p.line(l, t, -20, t - 70, c, 1.8); p.line(r, t, 660, t - 70, c, 1.8)
  p.line(l, horizon, -20, horizon + 76, c, 1.8); p.line(r, horizon, 660, horizon + 76, c, 1.8)
}

/** Kamerabewegung nach Storyboard-Konvention: dicke Pfeile am Bildrand, in Rotstift. */
function moveMarks(p: Pen, move: Shot['move']) {
  const arrow = (x1: number, y1: number, x2: number, y2: number, w = 7) => {
    const a = Math.atan2(y2 - y1, x2 - x1), s = w * 2.7
    const bx = x2 - Math.cos(a) * s, by = y2 - Math.sin(a) * s
    p.path(`M${f(x1)} ${f(y1)}Q${f((x1 + bx) / 2 + p.j(3))} ${f((y1 + by) / 2 + p.j(3))} ${f(bx)} ${f(by)}`, { stroke: RED, w })
    p.path(`M${f(x2)} ${f(y2)}L${f(bx + Math.sin(a) * s * 0.62)} ${f(by - Math.cos(a) * s * 0.62)}L${f(bx - Math.sin(a) * s * 0.62)} ${f(by + Math.cos(a) * s * 0.62)}Z`, { fill: RED, stroke: RED, w: 1 })
  }
  switch (move) {
    case 'schwenk-links': arrow(400, 334, 236, 334); break
    case 'schwenk-rechts': arrow(240, 334, 404, 334); break
    case 'neigen-hoch': arrow(610, 250, 610, 112); break
    case 'neigen-runter': arrow(610, 112, 610, 250); break
    case 'ranfahrt': case 'rueckfahrt': {
      const out = move === 'rueckfahrt'
      p.path(p.poly([[92, 52], [548, 52], [548, 308], [92, 308]], true, 1), { stroke: RED, w: 2 })
      for (const [ox, oy, ix, iy] of [[22, 14, 82, 47], [618, 14, 558, 47], [22, 346, 82, 313], [618, 346, 558, 313]] as const) out ? arrow(ix, iy, ox, oy, 4.5) : arrow(ox, oy, ix, iy, 4.5)
      break
    }
    case 'mitfahrt': arrow(236, 330, 404, 330); p.line(226, 345, 414, 345, RED, 2.5); for (let k = 0; k < 8; k++) p.line(236 + k * 24, 341, 236 + k * 24, 349, RED, 2); break
    case 'handkamera':
      for (const [x, y, a, b] of [[16, 16, 1, 1], [624, 16, -1, 1], [16, 344, 1, -1], [624, 344, -1, -1]] as const) p.path(p.curve([[x, y + b * 40], [x + a * 5, y + b * 26], [x - a * 3, y + b * 12], [x + a * 4, y], [x + a * 18, y + b * 4], [x + a * 32, y - b * 3], [x + a * 46, y + b * 2]], false, 0.5), { stroke: RED, w: 3 })
  }
}

export function sketchInner(shot: Shot, looks: Record<string, Look> = {}, marks = true): string {
  const p = new Pen(hash(shot.size + shot.angle + shot.set.join() + shot.figures.map((x) => x.name + x.x).join() + shot.caption.length))
  const { size, angle } = shot
  const horizon = angle === 'untersicht' ? 306 : angle === 'aufsicht' ? 168 : size === 'totale' ? 262 : 270
  const close = size === 'nah' || size === 'gross' || size === 'detail'
  const tilt = angle === 'untersicht' ? -1 : angle === 'aufsicht' ? 1 : 0
  const look = (n: string) => looks[n.toUpperCase()] ?? lookOf(n)

  if (angle === 'schraeg') p.raw('<g transform="rotate(-8 320 180) scale(1.18) translate(-49 -28)">')
  if (angle === 'vogel') {
    p.raw(`<rect x="-60" y="-60" width="760" height="480" fill="${shot.night ? '#8a8a88' : '#ececea'}"/>`)
    for (let k = 0; k < 9; k++) p.line(-10 + k * 84, -10, -10 + k * 84, 370, shot.night ? '#6d6d6b' : '#c9c9c7', 1.2)
    for (let k = 0; k < 6; k++) p.line(-10, 10 + k * 72, 650, 10 + k * 72, shot.night ? '#6d6d6b' : '#c9c9c7', 1.2)
    shot.figures.forEach((g, i) => drawTopFigure(p, g, i, look(g.name)))
  } else {
    background(p, shot, horizon)
    const H = SCALE[size].head
    const ink = shot.night && !shot.exterior ? '#2b2b2b' : shot.night ? '#1f1f1f' : FAR
    const u = size === 'totale' ? 16 : size === 'halbtotale' ? 27 : size === 'amerikanisch' ? 32 : size === 'halbnah' ? 38 : 48
    const floor = size === 'totale' ? 300 : size === 'halbtotale' ? 322 : horizon + H * 1.1
    const wide = shot.set.filter((s) => WIDE.has(s))
    const single = shot.set.filter((s) => !WIDE.has(s))
    if (size !== 'detail') {
      for (const s of wide) if (!close || s === 'haeuser' || s === 'wasser') PIECES[s](p, 320, s === 'strasse' ? horizon + 12 : close ? 250 : horizon, close ? 40 : u, ink, 1.6, shot.night)
      const taken = shot.figures.map((g) => g.x)
      const slots = [0.2, 0.82, 0.5, 0.36, 0.66].sort((a, b) => Math.min(...taken.map((t) => Math.abs(t - b)), 1) - Math.min(...taken.map((t) => Math.abs(t - a)), 1))
      const seat = (s: SetPiece) => s === 'bank' || s === 'stuhl' || s === 'sofa' || s === 'bett'
      single.slice(0, close ? 1 : 4).forEach((s, i) => {
        const sitter = seat(s) && shot.figures.find((g) => g.pose === 'sitzt' || g.pose === 'liegt')
        const sx = sitter ? sitter.x : slots[i % slots.length]!
        const y = WALL.has(s) && !shot.exterior ? (close ? 420 : horizon) : close ? 420 : floor
        PIECES[s](p, sx * FRAME.w, y, WALL.has(s) && !close ? u * 0.92 : u, ink, close ? 1.4 : 1.9, shot.night)
      })
    }
    // Hinten stehende zuerst; Blickrichtung „weg“ liegt als Schulterblick vorn.
    const order = [...shot.figures].sort((a, b) => Number(a.facing === 'weg') - Number(b.facing === 'weg'))
    for (const g of order) drawFigure(p, g, size, tilt, look(g.name))
    if (size === 'detail' && !shot.figures.length) detailMark(p, shot)
  }
  if (angle === 'schraeg') p.raw('</g>')
  if (marks) moveMarks(p, shot.move)
  return p.out.join('')
}

/** Detail ohne Figur: Papier, Bildschirm oder Gegenstand, je nach Beschreibung */
function detailMark(p: Pen, shot: Shot) {
  const c = shot.caption.toLowerCase()
  const line = shot.night ? INK : FAR
  if (/plan|zettel|brief|blatt|foto|karte|buch|notiz|zeitung|schild|papier|vertrag|skript/.test(c)) {
    p.path(p.poly([[214, 74], [430, 62], [438, 288], [222, 300]], true, 1.5), { fill: '#000', stroke: 'none', op: 0.2 })
    p.path(p.poly([[204, 64], [420, 56], [428, 278], [212, 288]], true, 1.5), { fill: PAPER, w: 3 })
    p.path(p.poly([[226, 90], [398, 84], [399, 112], [227, 118]], true), { fill: '#a3a3a1', stroke: 'none' })
    for (let k = 0; k < 5; k++) p.line(230, 146 + k * 26, 400 - (k % 2) * 44, 142 + k * 26, line, 2)
  } else if (/anzeige|monitor|bildschirm|display|handy|telefon|tablet|laptop|fernseh|uhr/.test(c)) {
    p.path(p.poly([[128, 96], [512, 96], [512, 256], [128, 256]], true, 1.5), { fill: '#5c5c5b', w: 3.2 })
    p.path(p.poly([[146, 114], [494, 114], [494, 238], [146, 238]], true, 1), { fill: '#1d1d1d', w: 2 })
    for (let k = 0; k < 3; k++) p.path(p.poly([[168 + k * 108, 134], [254 + k * 108, 134], [254 + k * 108, 218], [168 + k * 108, 218]], true, 1), { fill: '#d3d3d1', stroke: PAPER, w: 2 })
    for (let k = 0; k < 3; k++) p.line(168 + k * 108, 176, 254 + k * 108, 176, '#1d1d1d', 3)
  } else {
    p.raw('<ellipse cx="320" cy="292" rx="120" ry="20" fill="#000" opacity=".25"/>')
    p.path(p.curve([[244, 120], [250, 220], [262, 288], [320, 296], [378, 288], [390, 220], [396, 120]]), { fill: '#d3d3d1', w: 3.2 })
    p.raw(`<ellipse cx="320" cy="120" rx="76" ry="20" fill="${PAPER}" stroke="${INK}" stroke-width="3.2"/>`)
    p.path(p.curve([[372, 132], [366, 220], [352, 284], [376, 284], [390, 220], [395, 132]], true), { fill: '#000', stroke: 'none', op: 0.16 })
  }
}

export function strokesSvg(shot: Shot): string {
  const color = { tusche: INK, marker: '#8f8f8d', weiss: PAPER }
  return shot.strokes.map((s) => `<path d="${s.d.replace(/[^\d.,\s\-MLQCZ]/g, '')}" fill="none" stroke="${color[s.tone] ?? INK}" stroke-width="${f(Number(s.w) || 3)}" stroke-linecap="round" stroke-linejoin="round"${s.tone === 'marker' ? ' opacity=".55"' : ''}/>`).join('')
}

/** `marks` zeichnet die Kamerapfeile; im Animatic bewegt sich stattdessen das Bild. */
export function shotSvg(shot: Shot, looks: Record<string, Look> = {}, marks = true): string {
  const safe = shot.image && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(shot.image)
  const base = safe ? `<image href="${shot.image}" width="640" height="360" preserveAspectRatio="xMidYMid slice"/>` : sketchInner(shot, looks, marks)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" stroke-linejoin="round" stroke-linecap="round">${base}${strokesSvg(shot)}</svg>`
}
