import { Chunker, Resampler, wav } from '../core/listen'
import type { Lang } from '../core/types'
import type { AiProvider } from './ai'
import { capability } from './host'

interface ClaudeDictation {
  start(o?: { language?: string }): Promise<void>
  stop(): Promise<void>
  onPartial(h: (e: { text: string }) => void): () => void
  onFinal(h: (e: { text: string }) => void): () => void
  onState(h: (e: { state: string; reason?: string }) => void): () => void
}
interface Listener { text(final: string): void; partial(guess: string): void; active(on: boolean): void; error(message: string): void }
export interface Dictation {
  /** `names` hilft der Erkennung bei Eigennamen. */
  start(lang: Lang, names: string[]): void
  /** Erfüllt sich, wenn auch das letzte Tonstück geschrieben ist. */
  stop(): Promise<void>
  listen(h: Listener): () => void
}

function previewDictation(d: ClaudeDictation): Dictation {
  let fail: (m: string) => void = () => {}
  return {
    start(lang) {
      d.start({ language: lang }).catch((e: { code?: string }) => {
        if (e?.code === 'not_granted') fail('Das Mikrofon ist für diese Seite nicht freigegeben.')
        else if (e?.code !== 'dismissed' && e?.code !== 'stopped') fail('Das Diktat ist gerade nicht verfügbar.')
      })
    },
    stop: () => d.stop().catch(() => {}),
    listen(h) {
      fail = h.error
      const offs = [d.onFinal((e) => h.text(e.text)), d.onPartial((e) => h.partial(e.text)), d.onState((e) => h.active(e.state === 'listening' || e.state === 'starting'))]
      return () => offs.forEach((o) => o())
    },
  }
}

/** Nimmt auf und schickt den Ton in Sprechpausen an euren Server. Der Text wächst beim Sprechen mit. */
function serverDictation(hear: NonNullable<AiProvider['listen']>): Dictation {
  let h: Listener = { text() {}, partial() {}, active() {}, error() {} }
  let end: (() => void) | null = null
  let queue: Promise<unknown> = Promise.resolve()
  let pending = 0
  const start = async (lang: Lang, names: string[]) => {
    end?.()
    let live = true
    let close = () => {}
    end = () => { live = false; end = null; close(); h.active(false) }
    h.active(true)
    try {
      const session = (navigator as { audioSession?: { type: string } }).audioSession
      if (session) session.type = 'play-and-record'
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
      const ctx = new AudioContext()
      close = () => { stream.getTracks().forEach((t) => t.stop()); void ctx.close() }
      if (!live) { close(); return }
      await ctx.audioWorklet.addModule(new URL('recorder.js', document.baseURI).href)
      const chunker = new Chunker((c) => {
        pending++
        h.partial('…')
        const sound = wav(c)
        // Ein kurzer Aussetzer im Netz soll keinen Satz kosten.
        const sent = hear(sound, lang, names).catch(() => new Promise<string>((ok) => setTimeout(ok, 1200)).then(() => hear(sound, lang, names)))
        sent.catch(() => {})
        // Antworten in Sprechreihenfolge einsetzen, auch wenn eine spätere schneller ist
        queue = queue.then(() => sent).then((t) => { if (t) h.text(' ' + t) }, (e: Error) => { h.error(e.message); end?.() }).finally(() => { if (!--pending) h.partial('') })
      })
      const node = new AudioWorkletNode(ctx, 'recorder')
      const resampler = new Resampler(ctx.sampleRate)
      node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => { if (live) chunker.push(resampler.push(data)) }
      ctx.createMediaStreamSource(stream).connect(node)
      const shut = close
      close = () => { chunker.flush(); shut(); if (session) session.type = 'auto' }
    } catch (e) {
      const name = (e as DOMException).name
      h.error(name === 'NotAllowedError' ? 'Das Mikrofon ist gesperrt. Erlaube es SkriptKid in den Systemeinstellungen.' : name === 'NotFoundError' ? 'Kein Mikrofon gefunden.' : 'Die Aufnahme lässt sich nicht starten.')
      end?.()
    }
  }
  return { start: (lang, names) => void start(lang, names), stop: async () => { end?.(); await queue }, listen(x) { h = x; return () => { h = { text() {}, partial() {}, active() {}, error() {} } } } }
}

/** Ohne Server bleibt die Mikrofontaste der Tastatur, sie schreibt in dasselbe Feld. */
export async function findDictation(ai: AiProvider | null): Promise<Dictation | null> {
  const d = await capability<ClaudeDictation>('dictation')
  if (d) return previewDictation(d)
  return ai?.listen && typeof navigator.mediaDevices?.getUserMedia === 'function' ? serverDictation(ai.listen) : null
}
