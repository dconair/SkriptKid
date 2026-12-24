/** Mikrofonton für die Spracherkennung: auf 16 kHz bringen, an Sprechpausen teilen, als WAV verpacken. */
export const RATE = 16000

/** Rechnet fortlaufend um: Reste eines Blocks gehen in den nächsten ein, sonst fehlt alle paar Millisekunden ein Stück. */
export class Resampler {
  private rest = new Float32Array(0)
  /** Lage des nächsten Ausgabewerts, gemessen ab dem Anfang von `rest` */
  private at = 0
  constructor(private from: number) {}
  push(input: Float32Array): Float32Array {
    if (this.from === RATE) return input
    const step = this.from / RATE
    const all = new Float32Array(this.rest.length + input.length)
    all.set(this.rest); all.set(input, this.rest.length)
    const count = Math.max(0, Math.floor((all.length - this.at) / step))
    const out = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      // Mittelwert über das Fenster genügt als Tiefpass für Sprache.
      const a = Math.floor(this.at + i * step), b = Math.max(a + 1, Math.floor(this.at + (i + 1) * step))
      let sum = 0
      for (let k = a; k < b; k++) sum += all[k]!
      out[i] = sum / (b - a)
    }
    const next = this.at + count * step
    this.rest = all.slice(Math.floor(next))
    this.at = next - Math.floor(next)
    return out
  }
}

const FRAME = 480
/** Je länger das Stück, desto kürzer darf die Pause sein: So erscheint der Text auch bei schnellem Reden zügig. */
const pauseFor = (size: number) => (size > 12 * RATE ? 0.3 : size > 6 * RATE ? 0.45 : 0.65) * RATE
const MIN = 3 * RATE
const MAX = 27 * RATE

/** Sammelt Ton und gibt ein Stück heraus, sobald nach mindestens drei Sekunden eine Pause kommt. */
export class Chunker {
  private buf: Float32Array[] = []
  private size = 0
  private rest = new Float32Array(0)
  private quiet = 0
  private voiced = 0
  private floor = 0.004
  constructor(private out: (chunk: Float32Array) => void) {}

  push(samples: Float32Array) {
    const all = new Float32Array(this.rest.length + samples.length)
    all.set(this.rest); all.set(samples, this.rest.length)
    let at = 0
    for (; at + FRAME <= all.length; at += FRAME) this.frame(all.slice(at, at + FRAME))
    this.rest = all.slice(at)
  }
  private frame(f: Float32Array) {
    let sum = 0
    for (const x of f) sum += x * x
    const loud = Math.sqrt(sum / f.length)
    // Grundrauschen langsam mitlernen, damit auch ein lauter Raum Pausen hat
    this.floor = loud < this.floor ? loud * 0.5 + this.floor * 0.5 : Math.min(0.03, this.floor * 1.002)
    const speech = loud > Math.max(0.006, this.floor * 3)
    if (speech) { this.voiced += FRAME; this.quiet = 0 } else this.quiet += FRAME
    // Stille vor dem ersten Wort nicht mitschicken, nur einen kurzen Vorlauf behalten.
    if (!this.voiced && this.size > 0.3 * RATE) { this.size -= this.buf.shift()!.length }
    this.buf.push(f); this.size += FRAME
    if (this.voiced && ((this.size >= MIN && this.quiet >= pauseFor(this.size)) || this.size >= MAX)) this.flush()
  }
  /** Gibt den Rest heraus, wenn jemand darin gesprochen hat. */
  flush() {
    const heard = this.voiced > 0.12 * RATE
    if (heard) { const c = new Float32Array(this.size); let at = 0; for (const b of this.buf) { c.set(b, at); at += b.length }; this.out(c) }
    this.buf = []; this.size = this.quiet = this.voiced = 0
  }
}

export function wav(samples: Float32Array): Uint8Array<ArrayBuffer> {
  const bytes = new ArrayBuffer(44 + samples.length * 2)
  const v = new DataView(bytes)
  const word = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)) }
  word(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true)
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true)
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, samples.length * 2, true)
  samples.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true))
  return new Uint8Array(bytes)
}
