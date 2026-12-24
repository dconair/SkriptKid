import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { VoiceIn } from '../src/platform/voice/voice.worker'
import type { SpeechProvider } from '../src/platform/speech'

let asked: string[] = []
let hold = false
class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null
  postMessage(m: VoiceIn) {
    if (m.kind === 'load') { queueMicrotask(() => this.onmessage?.({ data: { kind: 'ready' } })); return }
    asked.push(m.text)
    if (!hold) queueMicrotask(() => this.onmessage?.({ data: { kind: 'clip', id: m.id, audio: new Float32Array(10), rate: 44100 } }))
  }
  terminate() {}
}
class FakeAudio {
  state = 'running'
  destination = {}
  resume() { return Promise.resolve() }
  createBuffer(_: number, n: number, rate: number) { return { duration: n / rate, copyToChannel() {} } }
  createBufferSource() { return { buffer: null, onended: null as (() => void) | null, connect() {}, start() { setTimeout(() => this.onended?.(), 0) }, stop() { this.onended?.() } } }
}
let speech: SpeechProvider
beforeEach(async () => {
  asked = []; hold = false
  vi.stubGlobal('Worker', FakeWorker); vi.stubGlobal('AudioContext', FakeAudio); vi.stubGlobal('navigator', {}); vi.stubGlobal('document', { baseURI: 'http://x/' })
  vi.resetModules()
  speech = (await import('../src/platform/speech')).speech!
})
afterEach(() => vi.unstubAllGlobals())
const line = (n: number) => ({ text: `Zeile ${n}`, voice: 'F1', gapMs: 0 })

it('spricht in langen Skripten sofort die gebrauchte Zeile und rechnet nur wenig voraus', async () => {
  hold = true
  const all = Array.from({ length: 600 }, (_, i) => line(i))
  speech.prepare(all, 'de')
  const run = speech.speak(all.slice(300), 'de', () => {}, () => {}).catch((e: Error) => e.constructor.name)
  await new Promise((r) => setTimeout(r, 20))
  // Zeile 0 lief schon, als nächste kommt die gebrauchte, nicht Zeile 1
  expect(asked).toEqual(['Zeile 0'])
  speech.stop()
  expect(await run).toBe('Interrupted')
})
it('rechnet jede Zeile einmal und setzt nach einem Sprung ohne Fehler fort', async () => {
  const heard: number[] = []
  await speech.speak([line(1), line(2), line(3)], 'de', (i) => heard.push(i), () => {})
  await speech.speak([line(2), line(3)], 'de', (i) => heard.push(i), () => {})
  expect(heard).toEqual([0, 1, 2, 0, 1])
  expect(asked).toEqual(['Zeile 1', 'Zeile 2', 'Zeile 3'])
  hold = true
  speech.prepare([line(4), line(5)], 'de')
  await new Promise((r) => setTimeout(r, 5))
  speech.stop()
  const again = speech.speak([line(5)], 'de', () => {}, () => {}).catch((e: Error) => e.constructor.name)
  await new Promise((r) => setTimeout(r, 5))
  speech.stop()
  expect(await again).toBe('Interrupted')
})
