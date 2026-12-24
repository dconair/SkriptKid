import { aiFormatHint, aiPrompt, AI_SYSTEM, readResult, type AiRequest, type AiResults, type AiTask } from '../../../shared/ai'
import type { PictureRequest } from '../../../shared/picture'
import type { Lang } from '../core/types'
import { getSetting, setSetting } from '../state/db'
import { capability } from './host'

export interface AiConnection { url: string; token: string }
export interface AiProvider {
  label: string
  run<T extends AiTask>(task: T, req: AiRequest, signal: AbortSignal): Promise<AiResults[T]>
  /** Zeichnet ein Bild und liefert es als Data-URL. Nur mit eigenem Server. */
  draw?(req: PictureRequest, signal: AbortSignal): Promise<string>
  /** Schreibt ein kurzes Tonstück (WAV) mit. Nur mit eigenem Server. */
  listen?(wav: Uint8Array<ArrayBuffer>, lang: Lang, names: string[]): Promise<string>
}

export class AiError extends Error {
  constructor(message: string, readonly cancelled = false) { super(message) }
}

interface Sample { json(input: string, opts: object): Promise<unknown> }
const SAMPLE_ERRORS: Record<string, string> = {
  not_granted: 'Claude ist für diese Seite nicht freigegeben. Lade sie neu, um noch einmal gefragt zu werden.',
  sampling_disabled: 'Claude steht für dieses Konto hier nicht zur Verfügung.',
  rate_limited: 'Das Nutzungslimit ist gerade erreicht. Versuch es später noch einmal.',
  session_expired: 'Die Anmeldung ist abgelaufen. Lade die Seite neu.',
  refused: 'Claude hat diese Beschreibung abgelehnt. Formuliere sie anders.',
  invalid_json: 'Die Antwort war unvollständig. Versuch es noch einmal oder beschreibe weniger auf einmal.',
  prompt_too_large: 'Der Text ist zu lang. Teile ihn auf.',
}

function previewAi(sample: Sample): AiProvider {
  return {
    label: 'Claude (Vorschau, über dein Claude-Konto)',
    async run(task, req, signal) {
      try {
        const raw = await sample.json(`${AI_SYSTEM}\n\n---\n\n${aiPrompt(task, req)}\n\n${aiFormatHint(task)}`, { signal, cache: false, modelTier: 'default' })
        return readResult(task, raw, req)
      } catch (e) {
        if (e instanceof Error) throw new AiError(e.message)
        const code = (e as { code?: string })?.code ?? ''
        throw new AiError(SAMPLE_ERRORS[code] ?? 'Claude hat nicht geantwortet. Versuch es noch einmal.', code === 'cancelled')
      }
    },
  }
}

function workerAi({ url, token }: AiConnection): AiProvider {
  const base = url.replace(/\/+$/, '')
  async function post<T>(path: string, body: BodyInit, type: string | null, signal?: AbortSignal): Promise<T> {
    let res: Response
    try {
      res = await fetch(base + path, { method: 'POST', signal, headers: { ...(type && { 'content-type': type }), authorization: `Bearer ${token}` }, body })
    } catch {
      if (signal?.aborted) throw new AiError('', true)
      throw new AiError('Der Server ist nicht erreichbar. Prüfe Verbindung und Adresse in den Einstellungen.')
    }
    const out = (await res.json().catch(() => null)) as { ok?: boolean; data?: T; error?: string } | null
    if (signal?.aborted) throw new AiError('', true)
    if (!out?.ok) throw new AiError(out?.error ?? `Der Server hat mit Fehler ${res.status} geantwortet.`)
    return out.data as T
  }
  return {
    label: 'Verbunden mit eurem Server',
    run: async (task, req, signal) => readResult(task, await post<unknown>(`/v1/ai/${task}`, JSON.stringify(req), 'application/json', signal), req),
    draw: (req, signal) => post<string>('/v1/image', JSON.stringify(req), 'application/json', signal),
    listen: (wav, lang, names) => {
      // Als Formular, nicht in der Adresse: Adressen landen in Serverprotokollen.
      const form = new FormData()
      form.append('lang', lang); form.append('names', names.slice(0, 20).join(', ')); form.append('audio', new Blob([wav], { type: 'audio/wav' }), 'ton.wav')
      return post<string>('/v1/listen', form, null)
    },
  }
}

export async function loadConnection(): Promise<AiConnection | null> {
  const c = await getSetting<AiConnection>('ai')
  return c?.url && c.token ? c : null
}
export const saveConnection = (c: AiConnection | null) => setSetting('ai', c)

export async function findAi(): Promise<AiProvider | null> {
  const own = await loadConnection()
  if (own) return workerAi(own)
  const sample = await capability<Sample>('sample')
  return sample ? previewAi(sample) : null
}
