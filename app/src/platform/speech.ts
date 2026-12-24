import { lineLang } from '../core/voices'
import type { Lang } from '../core/types'
import type { VoiceIn, VoiceOut } from './voice/voice.worker'

export interface SpeechLine { text: string; voice: string; gapMs: number }
/** `share` steigt beim Laden von 0 auf 1; `waiting` heißt: Der Ton rechnet noch, gleich geht es weiter. */
export interface SpeechStatus { loading: boolean; share: number; waiting: boolean }
export interface SpeechProvider {
  /** Im Klick aufrufen: Safari gibt Ton nur nach einer Berührung frei. */
  unlock(): void
  /** Rechnet die nächsten Zeilen im Voraus, damit das Gespräch ohne Lücke läuft. */
  prepare(lines: { text: string; voice: string }[], lang: Lang): void
  /** Spricht die Zeilen nacheinander. `onLine` meldet Beginn und Länge jeder Zeile, `onDone` ihr Ende. */
  speak(lines: SpeechLine[], lang: Lang, onLine: (i: number, seconds: number) => void, onDone: (i: number) => void): Promise<void>
  stop(): void
  watch(fn: (s: SpeechStatus) => void): () => void
}
export class Interrupted extends Error {}

interface Clip { audio: Float32Array<ArrayBuffer>; rate: number }
/** Rund zehn Minuten Ton im Speicher, danach fällt das Älteste heraus. */
const KEEP = 200
/** So viele Repliken rechnet das Animatic höchstens voraus. */
const AHEAD = 8
/** Danach gibt die App die rund 470 MB des Stimmenmodells wieder frei. Neu laden dauert zwei bis drei Sekunden. */
const IDLE_MS = 90_000
interface Job { key: string; text: string; voice: string; lang: Lang; ok(c: Clip): void; no(e: Error): void }

/** Zehn freie Stimmen, die auf dem Gerät selbst gerechnet werden: ohne Konto, ohne Kosten, ohne Netz. */
class LocalVoices implements SpeechProvider {
  private worker: Worker | null = null
  private ready: Promise<void> | null = null
  private ctx: AudioContext | null = null
  private source: AudioBufferSourceNode | null = null
  private clips = new Map<string, Promise<Clip>>()
  private open = new Map<number, { ok(c: Clip): void; no(e: Error): void }>()
  private next = 1
  private jobs: Job[] = []
  private busy = false
  private idle: ReturnType<typeof setTimeout> | undefined
  private run = 0
  private wake: (() => void) | null = null
  private state: SpeechStatus = { loading: false, share: 0, waiting: false }
  private watchers = new Set<(s: SpeechStatus) => void>()

  watch(fn: (s: SpeechStatus) => void) { this.watchers.add(fn); fn(this.state); return () => { this.watchers.delete(fn) } }
  private set(p: Partial<SpeechStatus>) { this.state = { ...this.state, ...p }; this.watchers.forEach((w) => w(this.state)) }

  unlock() {
    // Sonst bleibt der Ton auf dem iPhone stumm, wenn der Klingelschalter aus ist.
    const session = (navigator as { audioSession?: { type: string } }).audioSession
    if (session) session.type = 'playback'
    this.ctx ??= new AudioContext()
    if (this.ctx.state !== 'running') void this.ctx.resume()
  }

  private load(): Promise<void> {
    this.ready ??= new Promise<void>((resolve, reject) => {
      this.set({ loading: true, share: 0 })
      const w = new Worker(new URL('./voice/voice.worker.ts', import.meta.url), { type: 'module', name: 'stimmen' })
      const fail = (why: string) => {
        console.warn('Stimmen:', why)
        w.terminate(); this.worker = null; this.ready = null; this.clips.clear()
        this.open.forEach((o) => o.no(new Error('Die Stimmen sind ausgefallen.'))); this.open.clear()
        this.set({ loading: false })
        reject(new Error('Die Stimmen lassen sich auf diesem Gerät nicht laden.'))
      }
      w.onerror = (e) => fail(e.message || 'Hintergrundprozess gestoppt')
      w.onmessage = ({ data }: MessageEvent<VoiceOut>) => {
        if (data.kind === 'progress') this.set({ share: data.share })
        else if (data.kind === 'ready') { this.set({ loading: false, share: 1 }); resolve() }
        else if (data.kind === 'failed') fail(data.message)
        else { const o = this.open.get(data.id); this.open.delete(data.id); if (data.kind === 'clip') o?.ok(data); else o?.no(new Error(data.message)) }
      }
      this.worker = w
      w.postMessage({ kind: 'load', base: new URL('voices/', document.baseURI).href } satisfies VoiceIn)
    })
    return this.ready
  }

  /**
   * Der Rechner bekommt immer nur einen Auftrag. So steht die Zeile, die gerade gebraucht wird,
   * vorn, auch wenn in einem langen Skript Hunderte folgen, und nach einem Sprung wartet niemand.
   */
  private pump() {
    if (this.busy) return
    clearTimeout(this.idle)
    const job = this.jobs.shift()
    if (!job) { this.idle = setTimeout(() => { this.worker?.terminate(); this.worker = null; this.ready = null }, IDLE_MS); return }
    this.busy = true
    const free = () => { this.busy = false; this.pump() }
    this.load().then(() => new Promise<Clip>((ok, no) => {
      const id = this.next++
      this.open.set(id, { ok, no })
      this.worker!.postMessage({ kind: 'speak', id, text: job.text, voice: job.voice, lang: job.lang } satisfies VoiceIn)
    })).then(job.ok, job.no).finally(free)
  }
  private clip(text: string, voice: string, script: Lang, urgent: boolean): Promise<Clip> {
    const lang = lineLang(text, script)
    const key = `${voice}|${lang}|${text}`
    const waiting = this.jobs.findIndex((x) => x.key === key)
    if (waiting >= 0 && urgent) this.jobs.unshift(...this.jobs.splice(waiting, 1))
    let c = this.clips.get(key)
    if (c) this.clips.delete(key)
    else {
      c = new Promise<Clip>((ok, no) => { this.jobs[urgent ? 'unshift' : 'push']({ key, text, voice, lang, ok, no }) })
      c.catch(() => { if (this.clips.get(key) === c) this.clips.delete(key) })
      if (this.clips.size >= KEEP) this.clips.delete(this.clips.keys().next().value!)
    }
    this.clips.set(key, c)
    this.pump()
    return c
  }
  /** Noch nicht begonnene Aufträge fallen lassen, etwa nach einem Sprung */
  private clear() { for (const j of this.jobs.splice(0)) { this.clips.delete(j.key); j.no(new Interrupted()) } }

  prepare(lines: { text: string; voice: string }[], lang: Lang) { for (const l of lines.slice(0, AHEAD)) void this.clip(l.text, l.voice, lang, false).catch(() => {}) }

  private pause(ms: number): Promise<void> {
    return new Promise((r) => { const t = setTimeout(done, ms); const self = this; function done() { clearTimeout(t); self.wake = null; r() } this.wake = done })
  }

  async speak(lines: SpeechLine[], lang: Lang, onLine: (i: number, seconds: number) => void, onDone: (i: number) => void) {
    this.halt()
    const mine = ++this.run
    const check = () => { if (mine !== this.run) throw new Interrupted() }
    this.unlock()
    for (const [i, l] of lines.entries()) {
      const slow = setTimeout(() => { if (mine === this.run) this.set({ waiting: true }) }, 250)
      let c: Clip
      const clip = this.clip(l.text, l.voice, lang, true)
      this.prepare(lines.slice(i + 1), lang)
      try { [c] = await Promise.all([clip, this.pause(l.gapMs)]) } finally { clearTimeout(slow); if (mine === this.run) this.set({ waiting: false }) }
      check()
      const ctx = this.ctx!
      if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))])
      check()
      if (ctx.state !== 'running') throw new Error('Der Ton ist gesperrt. Tippe einmal auf „Abspielen“.')
      const buffer = ctx.createBuffer(1, Math.max(1, c.audio.length), c.rate)
      buffer.copyToChannel(c.audio, 0)
      const s = ctx.createBufferSource()
      s.buffer = buffer
      s.connect(ctx.destination)
      this.source = s
      await new Promise<void>((r) => { s.onended = () => r(); s.start(); onLine(i, buffer.duration) })
      check()
      onDone(i)
    }
  }
  private halt() {
    if (this.source) { try { this.source.stop() } catch { /* schon zu Ende */ } this.source = null }
    this.wake?.()
  }
  stop() { this.run++; this.halt(); this.clear(); this.set({ waiting: false }) }
}

export const speech: SpeechProvider | null = typeof Worker === 'undefined' || typeof AudioContext === 'undefined' ? null : new LocalVoices()
