import * as ort from 'onnxruntime-web/wasm'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { sentences, speakable } from '../../core/voices'
import type { Lang } from '../../core/types'

/** Supertonic 3 (Modell: OpenRAIL-M, Code: MIT). Vier Netze: Dauer, Text, Klang, Wellenform. */
const GRAPHS = ['duration_predictor', 'text_encoder', 'vector_estimator', 'vocoder'] as const
type Graph = (typeof GRAPHS)[number]
interface Manifest { parts: Record<Graph, string[]>; bytes: number; rate: number; chunk: number; dim: number }
interface Style { ttl: ort.Tensor; dp: ort.Tensor }
export interface Clip { audio: Float32Array<ArrayBuffer>; rate: number }

const STEPS = 5
const SPEED = 1.05
const PAUSE = 0.28

/** Feste Zufallszahlen je Text: Dieselbe Zeile klingt immer gleich. */
function noise(seed: number, n: number): Float32Array {
  const out = new Float32Array(n)
  let a = seed | 0
  const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  for (let i = 0; i < n; i += 2) {
    const r = Math.sqrt(-2 * Math.log(1 - rnd())), w = 2 * Math.PI * rnd()
    out[i] = r * Math.cos(w)
    if (i + 1 < n) out[i + 1] = r * Math.sin(w)
  }
  return out
}
const seedOf = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h }

/** Gleiche Lautheit für alle Stimmen, ohne zu übersteuern */
function level(a: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  let peak = 0, sum = 0, n = 0
  for (const x of a) { const v = Math.abs(x); if (v > peak) peak = v; if (v > 0.01) { sum += x * x; n++ } }
  if (!n || peak < 1e-4) return a
  const gain = Math.min(0.13 / Math.sqrt(sum / n), 0.9 / peak)
  for (let i = 0; i < a.length; i++) a[i]! *= gain
  return a
}

/** Die Gewichte stecken als Datenabschnitt in WebAssembly-Modulen, siehe scripts/voices.py. */
function weights(file: Uint8Array): Uint8Array {
  if (file[0] !== 0 || file[1] !== 0x61 || file[8] !== 0) throw new Error('Stimmdatei beschädigt')
  let at = 9
  while (file[at++]! & 128);
  return file.subarray(at + 1 + file[at]!)
}

export class Engine {
  private styles = new Map<string, Promise<Style>>()
  private constructor(private base: string, private nets: Record<Graph, ort.InferenceSession>, private indexer: number[], private m: Manifest) {}

  static async load(base: string, onProgress: (share: number) => void): Promise<Engine> {
    ort.env.wasm.numThreads = 1
    ort.env.wasm.wasmPaths = { wasm: wasmUrl }
    const get = async (name: string) => { const r = await fetch(base + name); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r }
    const m = (await (await get('manifest.json')).json()) as Manifest
    const indexer = (await (await get('indexer.json')).json()) as number[]
    let got = 0
    const nets = {} as Record<Graph, ort.InferenceSession>
    for (const g of GRAPHS) {
      const parts: Uint8Array[] = []
      for (const p of m.parts[g]) { const b = weights(new Uint8Array(await (await get(p)).arrayBuffer())); parts.push(b); got += b.length; onProgress(got / m.bytes) }
      const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
      let at = 0
      for (const p of parts) { all.set(p, at); at += p.length }
      nets[g] = await ort.InferenceSession.create(all, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
    }
    return new Engine(base, nets, indexer, m)
  }

  private style(id: string): Promise<Style> {
    let s = this.styles.get(id)
    if (!s) {
      s = fetch(`${this.base}${id}.json`).then((r) => { if (!r.ok) throw new Error(`${id}: ${r.status}`); return r.json() }).then((j: Record<'style_ttl' | 'style_dp', { dims: number[]; data: unknown[] }>) => {
        const t = (k: 'style_ttl' | 'style_dp') => new ort.Tensor('float32', Float32Array.from(j[k].data.flat(Infinity) as number[]), j[k].dims)
        return { ttl: t('style_ttl'), dp: t('style_dp') }
      })
      this.styles.set(id, s)
      // Nach einem Aussetzer beim nächsten Mal neu holen
      s.catch(() => this.styles.delete(id))
    }
    return s
  }

  async speak(text: string, voice: string, lang: Lang): Promise<Clip> {
    const style = await this.style(voice)
    const parts: Float32Array[] = []
    for (const s of sentences(speakable(text))) parts.push(await this.sentence(s, voice, lang, style))
    const { rate } = this.m
    const gap = Math.round(PAUSE * rate)
    const audio = new Float32Array(parts.reduce((n, p) => n + p.length, 0) + Math.max(0, parts.length - 1) * gap)
    let at = 0
    for (const p of parts) { audio.set(p, at); at += p.length + gap }
    return { audio: level(audio), rate }
  }

  private async sentence(text: string, voice: string, lang: Lang, style: Style): Promise<Float32Array> {
    const { nets, m } = this
    const ids = [...`<${lang}>${text.normalize('NFKD')}</${lang}>`].map((c) => this.indexer[c.codePointAt(0)!] ?? -1).filter((i) => i >= 0)
    const text_ids = new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length])
    const text_mask = new ort.Tensor('float32', new Float32Array(ids.length).fill(1), [1, 1, ids.length])
    const only = async (net: ort.InferenceSession, feeds: Record<string, ort.Tensor>) => { const o = await net.run(feeds); return o[net.outputNames[0]!]! }
    const seconds = ((await only(nets.duration_predictor, { text_ids, style_dp: style.dp, text_mask })).data as Float32Array)[0]! / SPEED
    const samples = Math.floor(seconds * m.rate)
    const text_emb = await only(nets.text_encoder, { text_ids, style_ttl: style.ttl, text_mask })
    const len = Math.max(1, Math.ceil(samples / m.chunk))
    let latent = new ort.Tensor('float32', noise(seedOf(voice + text), m.dim * len), [1, m.dim, len])
    const latent_mask = new ort.Tensor('float32', new Float32Array(len).fill(1), [1, 1, len])
    const total_step = new ort.Tensor('float32', [STEPS], [1])
    for (let i = 0; i < STEPS; i++) {
      latent = (await only(nets.vector_estimator, { noisy_latent: latent, text_emb, style_ttl: style.ttl, text_mask, latent_mask, current_step: new ort.Tensor('float32', [i], [1]), total_step })) as typeof latent
    }
    const wave = (await only(nets.vocoder, { latent })).data as Float32Array
    return wave.slice(0, samples)
  }
}
