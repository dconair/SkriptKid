import Anthropic from '@anthropic-ai/sdk'
import { AI_SCHEMAS, AI_SYSTEM, AI_TASKS, aiPrompt, LIMITS, readRequest, readResult, type AiRequest, type AiTask } from '../../shared/ai'

/**
 * Hält den API-Schlüssel und reicht genau die vier Aufgaben der App an Claude weiter.
 * Kein offener Proxy: Prompt, Modell und Antwortformat legt der Server fest.
 * Skripttexte werden weder gespeichert noch protokolliert.
 */
/** Erst beim Schreiben merkt die Laufzeit, dass die App weg ist. Kurz halten, sonst schreibt Claude ungelesen weiter. */
const HEARTBEAT_MS = 2_000
const MAX_BODY = LIMITS.total * 4

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url)
    const cors = corsHeaders(request, env)
    if (request.method === 'OPTIONS') return new Response(null, { status: cors ? 204 : 403, headers: cors ?? {} })
    const reply = (status: number, body: object, extra: Record<string, string> = {}) =>
      Response.json(body, { status, headers: { ...cors, 'cache-control': 'no-store', ...extra } })
    const fail = (status: number, error: string, extra?: Record<string, string>) => reply(status, { ok: false, error }, extra)

    if (request.headers.has('origin') && !cors) return fail(403, 'Diese App ist für den Server nicht freigegeben.')
    if (pathname === '/v1/health' && request.method === 'GET') return reply(200, { ok: true })

    const task = pathname.match(/^\/v1\/ai\/([a-z]+)$/)?.[1] as AiTask | undefined
    if (!task || !AI_TASKS.includes(task)) return fail(404, 'Diese Adresse gibt es nicht.')
    if (request.method !== 'POST') return fail(405, 'Hier geht nur POST.', { allow: 'POST' })

    const person = await whoIs(request.headers.get('authorization'), env.ACCESS_CODES)
    if (!person) return fail(401, 'Der Zugangscode stimmt nicht. Prüfe ihn in den Einstellungen.')
    if (!(await env.LIMITER.limit({ key: person })).success) return fail(429, 'Zu viele Anfragen in kurzer Zeit. Warte eine Minute.', { 'retry-after': '60' })

    const raw = await readLimited(request, MAX_BODY)
    if (raw === null) return fail(413, 'Der Text ist zu lang. Teile ihn auf.')
    let input: AiRequest | null = null
    try { input = readRequest(JSON.parse(raw)) } catch { /* bleibt null */ }
    if (!input) return fail(400, 'Die Anfrage ist leer, zu lang oder unlesbar.')

    return stream(task, input, person, env, { ...cors, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, request.signal)
  },
} satisfies ExportedHandler<Env>

/**
 * Antwortet sofort und hält die Leitung mit Leerzeichen offen, bis Claude fertig ist.
 * Leerzeichen vor dem Objekt sind gültiges JSON, die App braucht keinen eigenen Parser.
 */
function stream(task: AiTask, input: AiRequest, person: string, env: Env, headers: Record<string, string>, signal: AbortSignal): Response {
  const encoder = new TextEncoder()
  const abort = new AbortController()
  signal.addEventListener('abort', () => abort.abort(), { once: true })
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const beat = setInterval(() => { try { controller.enqueue(encoder.encode(' ')) } catch { abort.abort() } }, HEARTBEAT_MS)
      // Bewusst ohne ctx.waitUntil: Geht die App, soll auch die Anfrage an Claude enden.
      void ask(task, input, person, env, abort.signal).then(
        (data) => ({ ok: true, data }),
        (e: unknown) => ({ ok: false, error: explain(e, task) }),
      ).then((result) => {
        clearInterval(beat)
        if (abort.signal.aborted) return
        controller.enqueue(encoder.encode(JSON.stringify(result)))
        controller.close()
      })
    },
    // Bricht die App ab, hört auch Claude auf zu schreiben und kostet nichts mehr.
    cancel() { abort.abort() },
  })
  return new Response(body, { headers })
}

class Shown extends Error {}

async function ask(task: AiTask, input: AiRequest, person: string, env: Env, signal: AbortSignal) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined, maxRetries: 2 })
  const message = await client.beta.messages.stream({
    model: env.AI_MODEL,
    max_tokens: 32000,
    // Lehnt eine Schutzprüfung harmlosen Krimistoff ab, übernimmt das von Anthropic empfohlene Ausweichmodell.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [{ type: 'text', text: AI_SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: aiPrompt(task, input) }],
    output_config: { effort: task === 'needs' ? 'low' : 'medium', format: { type: 'json_schema', schema: AI_SCHEMAS[task] } },
  }, { signal }).finalMessage()

  const { usage } = message
  console.log(JSON.stringify({ message: 'claude', task, person, model: message.model, stop: message.stop_reason, input: usage.input_tokens, cached: usage.cache_read_input_tokens, output: usage.output_tokens }))

  if (message.stop_reason === 'refusal') throw new Shown('Claude hat diese Beschreibung abgelehnt. Formuliere sie anders.')
  if (message.stop_reason === 'max_tokens') throw new Shown('Die Antwort wurde zu lang. Beschreibe weniger auf einmal.')
  if (message.stop_reason !== 'end_turn') throw new Shown('Die Antwort war unvollständig. Versuch es noch einmal.')
  const last = message.content.findLast((b) => b.type === 'text')
  try { return readResult(task, JSON.parse(last?.text ?? ''), input) } catch { throw new Shown('Die Antwort war unvollständig. Versuch es noch einmal.') }
}

function explain(e: unknown, task: AiTask): string {
  if (e instanceof Shown) return e.message
  if (e instanceof Anthropic.APIUserAbortError) return ''
  console.error(JSON.stringify({ message: 'claude-fehler', task, status: e instanceof Anthropic.APIError ? e.status : undefined, type: e instanceof Error ? e.name : typeof e }))
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return 'Der API-Schlüssel auf dem Server ist ungültig oder gesperrt.'
  if (e instanceof Anthropic.RateLimitError) return 'Das Kontingent bei Anthropic ist gerade erschöpft. Versuch es gleich noch einmal.'
  if (e instanceof Anthropic.BadRequestError) return 'Claude konnte die Anfrage nicht verarbeiten. Prüfe Guthaben und Modell in der Claude Console.'
  return 'Claude ist gerade nicht erreichbar. Versuch es gleich noch einmal.'
}

function corsHeaders(request: Request, env: Env): Record<string, string> | null {
  const origin = request.headers.get('origin')
  if (!origin || !env.ALLOWED_ORIGINS.split(',').some((o) => o.trim() === origin)) return null
  return { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST, GET', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '86400', vary: 'origin' }
}

/** Prüft den Zugangscode in gleichbleibender Zeit und liefert den Namen der Person. */
async function whoIs(header: string | null, codes: string): Promise<string | null> {
  const given = header?.match(/^Bearer (.{16,200})$/)?.[1]
  if (!given) return null
  const digest = (s: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  const mine = await digest(given)
  let found: string | null = null
  for (const entry of codes.split(',')) {
    const at = entry.indexOf(':')
    const code = entry.slice(at + 1).trim()
    // Kurze Codes sind erratbar und zählen nicht.
    if (at < 1 || code.length < 16) continue
    if (crypto.subtle.timingSafeEqual(mine, await digest(code))) found = entry.slice(0, at).trim()
  }
  return found
}

async function readLimited(request: Request, max: number): Promise<string | null> {
  if (Number(request.headers.get('content-length') ?? 0) > max) return null
  if (!request.body) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of request.body as ReadableStream<Uint8Array>) {
    size += chunk.byteLength
    if (size > max) return null
    chunks.push(chunk)
  }
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer())
}
