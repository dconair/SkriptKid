import { aiFormatHint, aiPrompt, AI_SYSTEM, readResult, type AiRequest, type AiResults, type AiTask } from '../../../shared/ai'
import { getSetting, setSetting } from '../state/db'
import { capability } from './host'

export interface AiConnection { url: string; token: string }
export interface AiProvider { label: string; run<T extends AiTask>(task: T, req: AiRequest, signal: AbortSignal): Promise<AiResults[T]> }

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
  return {
    label: 'Claude über euren Server',
    async run(task, req, signal) {
      let res: Response
      try {
        res = await fetch(`${url.replace(/\/+$/, '')}/v1/ai/${task}`, {
          method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(req),
        })
      } catch (e) {
        if (signal.aborted) throw new AiError('', true)
        throw new AiError('Der Server ist nicht erreichbar. Prüfe Verbindung und Adresse in den Einstellungen.')
      }
      const body = (await res.json().catch(() => null)) as { ok?: boolean; data?: unknown; error?: string } | null
      if (signal.aborted) throw new AiError('', true)
      if (!body?.ok) throw new AiError(body?.error ?? `Der Server hat mit Fehler ${res.status} geantwortet.`)
      return readResult(task, body.data, req)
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
