import type { Lang } from '../core/types'
import { capability } from './host'

interface ClaudeDictation {
  start(o?: { language?: string }): Promise<void>
  stop(): Promise<void>
  onPartial(h: (e: { text: string }) => void): () => void
  onFinal(h: (e: { text: string }) => void): () => void
  onState(h: (e: { state: string; reason?: string }) => void): () => void
}
export interface Dictation {
  start(lang: Lang): void
  stop(): void
  listen(h: { text(final: string): void; partial(guess: string): void; active(on: boolean): void; error(message: string): void }): () => void
}

/** Eigene Mikrofontaste nur dort, wo sie zuverlässig ist. Auf Telefonen diktiert man über die Taste der Tastatur. */
export async function findDictation(): Promise<Dictation | null> {
  const d = await capability<ClaudeDictation>('dictation')
  if (!d) return null
  let fail: (m: string) => void = () => {}
  return {
    start(lang) {
      d.start({ language: lang }).catch((e: { code?: string }) => {
        if (e?.code === 'not_granted') fail('Das Mikrofon ist für diese Seite nicht freigegeben.')
        else if (e?.code !== 'dismissed' && e?.code !== 'stopped') fail('Das Diktat ist gerade nicht verfügbar.')
      })
    },
    stop: () => { d.stop().catch(() => {}) },
    listen(h) {
      fail = h.error
      const offs = [d.onFinal((e) => h.text(e.text)), d.onPartial((e) => h.partial(e.text)), d.onState((e) => h.active(e.state === 'listening' || e.state === 'starting'))]
      return () => offs.forEach((o) => o())
    },
  }
}
