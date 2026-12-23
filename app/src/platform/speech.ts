import type { Lang } from '../core/types'
import { hash } from '../core/sketch'
import { capability, invoke, isAndroid, isNative } from './host'

export interface VoiceOption { id: string; label: string }
export interface SpeechLine { text: string; speaker: string; voice?: string; gapMs: number }
export interface SpeechProvider {
  /** Kurzer Hinweis zu Herkunft und Grenzen der Stimmen */
  note: string
  voices(lang: Lang): Promise<VoiceOption[]>
  /** Spricht die Zeilen nacheinander. `onLine` meldet den Beginn, `onDone` das Ende jeder Zeile. */
  speak(lines: SpeechLine[], lang: Lang, onLine: (i: number) => void, onDone: (i: number) => void): Promise<void>
  stop(): void
}

export class Interrupted extends Error {}
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Gibt Figuren ohne gewählte Stimme eine feste, unterscheidbare Stimme. */
function autoVoice(speaker: string, voices: VoiceOption[]): string | undefined {
  return voices.length ? voices[hash(speaker) % voices.length]!.id : undefined
}

interface ClaudeTts {
  speak(lines: { text: string; voice?: string; gapBeforeMs?: number; id?: string }[], o?: { language?: string }): Promise<unknown>
  stop(): Promise<void>
  onLine(h: (e: { line: number }) => void): () => void
}

function previewSpeech(tts: ClaudeTts): SpeechProvider {
  const names = [['buttery', 'Stimme A'], ['airy', 'Stimme B'], ['glassy', 'Stimme C'], ['rounded', 'Stimme D']] as const
  const all = names.map(([id, label]) => ({ id, label }))
  return {
    note: 'Vorschau-Stimmen von Claude. Auf Deutsch können sie ähnlich klingen; in der App sprechen die Stimmen des Geräts.',
    voices: async () => all,
    async speak(lines, lang, onLine, onDone) {
      let last = -1
      const off = tts.onLine(({ line }) => { if (last >= 0) onDone(last); last = line; onLine(line) })
      try {
        await tts.speak(lines.map((l) => ({ text: l.text.slice(0, 1990), voice: l.voice ?? autoVoice(l.speaker, all), gapBeforeMs: l.gapMs })), { language: lang })
        if (last >= 0) onDone(last)
      } catch (e) {
        const code = (e as { code?: string })?.code
        if (code === 'stopped') throw new Interrupted()
        throw new Error(code === 'rate_limited' ? 'Die Vorschau-Stimmen haben gerade ihr Limit erreicht.' : code === 'not_granted' ? 'Vorlesen ist für diese Seite ausgeschaltet.' : 'Die Stimme konnte nicht abgespielt werden.')
      } finally { off() }
    },
    stop: () => { tts.stop().catch(() => {}) },
  }
}

function systemSpeech(synth: SpeechSynthesis): SpeechProvider {
  let run = 0
  const list = async (lang: Lang) => {
    if (!synth.getVoices().length) await Promise.race([new Promise((r) => synth.addEventListener('voiceschanged', r, { once: true })), wait(800)])
    return synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang))
  }
  return {
    note: 'Stimmen dieses Geräts, kostenlos und offline. Nur zum Anhören: Apple erlaubt ihre Nutzung in Veröffentlichungen nicht.',
    voices: async (lang) => (await list(lang)).map((v) => ({ id: v.voiceURI, label: v.name.replace(/\s*\(.*\)$/, '') })),
    async speak(lines, lang, onLine, onDone) {
      const mine = ++run
      const voices = await list(lang)
      const options = voices.map((v) => ({ id: v.voiceURI, label: v.name }))
      for (const [i, l] of lines.entries()) {
        await wait(l.gapMs)
        if (mine !== run) throw new Interrupted()
        const id = l.voice ?? autoVoice(l.speaker, options)
        await new Promise<void>((resolve, reject) => {
          const u = new SpeechSynthesisUtterance(l.text)
          u.lang = lang === 'de' ? 'de-DE' : 'en-US'
          u.voice = voices.find((v) => v.voiceURI === id) ?? null
          // Bei wenigen Stimmen unterscheidet die Tonhöhe die Figuren.
          if (!l.voice && l.speaker) u.pitch = 0.82 + (hash('p' + l.speaker) % 5) * 0.09
          u.onstart = () => onLine(i)
          u.onend = () => { onDone(i); resolve() }
          u.onerror = (e) => (e.error === 'canceled' || e.error === 'interrupted' ? reject(new Interrupted()) : reject(new Error('Die Stimme konnte nicht abgespielt werden.')))
          synth.speak(u)
        })
        if (mine !== run) throw new Interrupted()
      }
    },
    stop: () => { run++; synth.cancel() },
  }
}

/** Android-WebView kennt kein speechSynthesis, deshalb das native Plugin (tauri-plugin-tts). */
function nativeSpeech(): SpeechProvider {
  let run = 0
  const list = async (lang: Lang): Promise<VoiceOption[]> => {
    const r = await invoke<{ voices?: { id: string; name: string; language: string }[] }>('plugin:tts|get_voices', { payload: { language: lang } }).catch(() => ({ voices: [] }))
    return (r.voices ?? []).map((v) => ({ id: v.id, label: v.name }))
  }
  return {
    note: 'Stimmen dieses Geräts, kostenlos und offline. Nur zum Anhören, nicht für Veröffentlichungen.',
    voices: list,
    async speak(lines, lang, onLine, onDone) {
      const mine = ++run
      const { addPluginListener } = await import('@tauri-apps/api/core')
      const waiting = new Map<string, (how: 'finish' | 'cancel' | 'error') => void>()
      const early = new Map<string, 'finish' | 'cancel' | 'error'>()
      let begin = () => {}
      const offs = await Promise.all([
        addPluginListener('tts', 'speech:start', () => begin()),
        ...(['finish', 'cancel', 'error'] as const).map((how) => addPluginListener('tts', `speech:${how}`, (e: { id?: string }) => {
          if (!e.id) return
          const done = waiting.get(e.id)
          if (done) done(how)
          else early.set(e.id, how)
        })),
      ])
      try {
        const voices = await list(lang)
        for (const [i, l] of lines.entries()) {
          await wait(l.gapMs)
          if (mine !== run) throw new Interrupted()
          begin = () => { begin = () => {}; onLine(i) }
          const { utteranceId: id } = await invoke<{ utteranceId?: string }>('plugin:tts|speak', {
            payload: { text: l.text, language: lang === 'de' ? 'de-DE' : 'en-US', voiceId: l.voice ?? autoVoice(l.speaker, voices), rate: 1, pitch: l.voice ? 1 : 0.85 + (hash('p' + l.speaker) % 4) * 0.1, volume: 1, queueMode: 'flush' },
          })
          const how = id ? early.get(id) ?? (await new Promise<'finish' | 'cancel' | 'error'>((r) => waiting.set(id, r))) : 'error'
          if (mine !== run || how === 'cancel') throw new Interrupted()
          if (how === 'error') throw new Error('Die Stimme konnte nicht abgespielt werden.')
          onDone(i)
        }
      } finally { offs.forEach((o) => void o.unregister()) }
    },
    stop: () => { run++; invoke('plugin:tts|stop').catch(() => {}) },
  }
}

export async function findSpeech(): Promise<SpeechProvider | null> {
  if (isNative && isAndroid) return nativeSpeech()
  const tts = await capability<ClaudeTts>('tts')
  if (tts) return previewSpeech(tts)
  return typeof speechSynthesis === 'undefined' ? null : systemSpeech(speechSynthesis)
}
