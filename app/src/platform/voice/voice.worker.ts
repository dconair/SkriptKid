import type { Lang } from '../../core/types'
import { Engine } from './engine'

/** Rechnet Stimmen abseits der Oberfläche, damit Tippen und Animatic flüssig bleiben. */
export type VoiceIn = { kind: 'load'; base: string } | { kind: 'speak'; id: number; text: string; voice: string; lang: Lang }
export type VoiceOut = { kind: 'progress'; share: number } | { kind: 'ready' } | { kind: 'failed'; message: string } | { kind: 'clip'; id: number; audio: Float32Array<ArrayBuffer>; rate: number } | { kind: 'error'; id: number; message: string }

const say = (m: VoiceOut, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move)
let engine: Promise<Engine> | null = null
let chain: Promise<unknown> = Promise.resolve()

self.onmessage = ({ data }: MessageEvent<VoiceIn>) => {
  if (data.kind === 'load') {
    engine ??= Engine.load(data.base, (share) => say({ kind: 'progress', share }))
    engine.then(() => say({ kind: 'ready' }), (e: Error) => { engine = null; say({ kind: 'failed', message: e.message }) })
    return
  }
  const { id, text, voice, lang } = data
  chain = chain.then(async () => {
    try {
      const c = await (await engine!).speak(text, voice, lang)
      say({ kind: 'clip', id, ...c }, [c.audio.buffer])
    } catch (e) { say({ kind: 'error', id, message: (e as Error).message }) }
  })
}
