// Startet den Worker in der echten Laufzeit und stellt ihm einen Nachbau der Claude-API gegenüber.
// Keine Netzaufrufe nach außen, keine Kosten.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { after, before, beforeEach, test } from 'node:test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createTestHarness, experimental_readRawConfig } from 'wrangler'

const CODE = 'a'.repeat(24)
const KEY = 'sk-test-nur-fuer-den-test'
const ORIGIN = 'tauri://localhost'
const scene = {
  heading: { place: 'INT', location: 'Küche', sub: '', time: 'Nacht' }, synopsis: 'Kurz.', characters: [{ name: 'Lea', description: '30', speaks: true }],
  extras: [], props: ['Brezel'], elements: [{ type: 'action', text: 'LEA knetet.' }], shots: [{ size: 'totale', angle: 'normal', move: 'fest', figures: [], set: [], caption: 'Küche', covers: [0] }],
}
let next, calls, server, api

const sse = (res, stop, text) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const send = (e) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
  send({ type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 900 } } })
  if (text) {
    send({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
    for (const part of text.match(/[\s\S]{1,40}/g)) send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: part } })
    send({ type: 'content_block_stop', index: 0 })
  }
  send({ type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 50 } })
  send({ type: 'message_stop' })
  res.end()
}

before(async () => {
  api = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c)).on('end', () => { calls.push({ headers: req.headers, body: JSON.parse(body), url: req.url, res }); next(res) })
  })
  await new Promise((r) => api.listen(0, '127.0.0.1', r))
  // Workers AI läuft nur bei Cloudflare. Im Test antwortet stattdessen ein kleiner Nachbau.
  const root = new URL('..', import.meta.url).pathname
  const { ai, $schema, ...config } = experimental_readRawConfig({ config: `${root}wrangler.jsonc` }).rawConfig
  assert.equal(ai.binding, 'AI')
  mkdirSync(`${root}.wrangler/test`, { recursive: true })
  writeFileSync(`${root}.wrangler/test/api.json`, JSON.stringify({ ...config, main: '../../src/index.ts', services: [{ binding: 'AI', service: 'fake-ai' }] }))
  writeFileSync(`${root}.wrangler/test/ai.json`, JSON.stringify({ name: 'fake-ai', main: '../../test/fake-ai.mjs', compatibility_date: config.compatibility_date }))
  server = createTestHarness({
    root,
    workers: [{ configPath: './.wrangler/test/api.json', vars: { ANTHROPIC_BASE_URL: `http://127.0.0.1:${api.address().port}` }, secrets: { ANTHROPIC_API_KEY: KEY, ACCESS_CODES: `dav1d:${CODE},kurz:123, gast: ${'b'.repeat(20)}` } }, { configPath: './.wrangler/test/ai.json' }],
  })
  await server.listen()
})
after(async () => { await server.close(); api.closeAllConnections(); api.close() })
beforeEach(() => { calls = []; next = (res) => sse(res, 'end_turn', JSON.stringify(scene)); server.clearLogs() })

const post = (path, body, { code = CODE, origin = ORIGIN } = {}) => server.fetch(path, {
  method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { 'content-type': 'application/json', ...(code && { authorization: `Bearer ${code}` }), ...(origin && { origin }) },
})

test('schreibt eine Szene mit festem Modell, Schema und Cache', async () => {
  const res = await post('/v1/ai/scene', { lang: 'de', instruction: 'Lea bäckt nachts GEHEIMTEXT.', model: 'irgendwas', system: 'überschreiben' })
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN)
  const out = await res.json()
  assert.equal(out.ok, true)
  assert.equal(out.data.characters[0].name, 'LEA')
  const { body, headers } = calls[0]
  assert.equal(headers.authorization, `Bearer ${KEY}`)
  assert.equal(body.model, 'claude-sonnet-5-6')
  assert.equal(body.output_config.format.type, 'json_schema')
  assert.equal(body.system[0].cache_control.type, 'ephemeral')
  assert.ok(!JSON.stringify(body).includes('überschreiben'))
  assert.equal(body.fallbacks, 'default')
  const logs = JSON.stringify(server.getLogs())
  assert.ok(logs.includes('dav1d'), 'Verbrauch wird pro Person protokolliert')
  for (const secret of ['GEHEIMTEXT', 'knetet', KEY, CODE]) assert.ok(!logs.includes(secret), `Protokoll enthält ${secret}`)
})

test('lässt nur bekannte Codes und Herkünfte zu', async () => {
  const ask = { instruction: 'x' }
  assert.equal((await post('/v1/ai/scene', ask, { code: 'falsch'.repeat(4) })).status, 401)
  assert.equal((await post('/v1/ai/scene', ask, { code: null })).status, 401)
  assert.equal((await post('/v1/ai/scene', ask, { code: '123' })).status, 401)
  assert.equal((await post('/v1/ai/scene', ask, { origin: 'https://fremd.example' })).status, 403)
  assert.equal((await post('/v1/ai/scene', ask, { code: 'b'.repeat(20) })).status, 200)
  const pre = await server.fetch('/v1/ai/scene', { method: 'OPTIONS', headers: { origin: ORIGIN, 'access-control-request-method': 'POST' } })
  assert.equal(pre.status, 204)
  assert.match(pre.headers.get('access-control-allow-headers'), /authorization/)
  assert.equal(calls.length, 1)
})

test('weist Unbrauchbares ab, bevor es Geld kostet', async () => {
  assert.equal((await post('/v1/ai/scene', 'kein json')).status, 400)
  assert.equal((await post('/v1/ai/scene', { instruction: '' })).status, 400)
  assert.equal((await post('/v1/ai/scene', { instruction: 'x', before: 'a'.repeat(300000) })).status, 413)
  assert.equal((await post('/v1/ai/alles', { instruction: 'x' })).status, 404)
  assert.equal((await server.fetch('/v1/ai/scene', { headers: { origin: ORIGIN } })).status, 405)
  assert.equal(calls.length, 0)
})

test('übersetzt Fehlschläge in verständliche Hinweise', async () => {
  const run = async (fn) => { next = fn; const r = await (await post('/v1/ai/scene', { instruction: 'x' }, { code: 'b'.repeat(20) })).json(); assert.equal(r.ok, false); return r.error }
  assert.match(await run((r) => sse(r, 'refusal', '')), /abgelehnt/)
  assert.match(await run((r) => sse(r, 'max_tokens', '{"a":')), /zu lang/)
  assert.match(await run((r) => sse(r, 'schema_enforcement_failed', '')), /unvollständig/)
  assert.match(await run((r) => sse(r, 'end_turn', 'nur Text')), /unvollständig/)
  assert.match(await run((r) => r.writeHead(401, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"authentication_error","message":"x"}}')), /API-Schlüssel/)
})

const picture = { kind: 'bild', size: 'gross', angle: 'normal', picture: 'Oskar pours tea.', people: [{ name: 'OSKAR', look: '74, Mantel', pose: 'sitzt', facing: 'rechts', x: 0.2 }], night: true, refs: [{ name: 'OSKAR', image: 'data:image/jpeg;base64,/9j/4AAQ' }], seed: 7 }
test('zeichnet ein Bild mit festem Stil und Figurenvorlage', async () => {
  const out = await (await post('/v1/image', picture)).json()
  assert.equal(out.ok, true, out.error)
  const seen = JSON.parse(atob(out.data.split(',')[1]))
  assert.match(out.data, /^data:image\/jpeg;base64,/)
  assert.equal(seen.model, '@cf/black-forest-labs/flux-2-klein-4b')
  assert.match(seen.prompt, /^Hand-drawn film storyboard panel.*Tight close-up.*Oskar pours tea\..*OSKAR \(sitting, on the left, facing right\): 74, Mantel \(the person in image 1/)
  assert.deepEqual([seen.width, seen.height, seen.seed, seen.image], ['1024', '576', '7', 6])
})
test('lehnt fremde Bilder und leere Angaben ab', async () => {
  for (const bad of [{ ...picture, picture: '' }, { ...picture, refs: [{ name: 'X', image: 'https://example.com/x.jpg' }] }, 'kein json', { kind: 'figur', people: [] }]) assert.equal((await post('/v1/image', bad)).status, 400)
  assert.equal((await post('/v1/image', picture, { code: 'falsch' })).status, 401)
  assert.equal((await post('/v1/image', { ...picture, x: 'y'.repeat(900_000) })).status, 413)
})
test('nennt ein aufgebrauchtes Tageskontingent beim Namen', async () => {
  const res = await post('/v1/image', { ...picture, picture: 'KONTINGENT' })
  assert.equal(res.status, 502)
  assert.match((await res.json()).error, /Tageskontingent/)
})
test('schreibt Diktat mit und hilft mit den Namen', async () => {
  const sound = new Uint8Array(400); sound.set(new TextEncoder().encode('RIFF'))
  const send = async (bytes, lang, names = '') => {
    const form = new FormData(); form.append('lang', lang); form.append('names', names); form.append('audio', new Blob([bytes], { type: 'audio/wav' }), 'ton.wav')
    const packed = new Response(form)
    return server.fetch('/v1/listen', { method: 'POST', body: Buffer.from(await packed.arrayBuffer()), headers: { authorization: `Bearer ${CODE}`, origin: ORIGIN, 'content-type': packed.headers.get('content-type') } })
  }
  const out = await (await send(sound, 'en', 'Oskar, Juna<b>')).json()
  assert.deepEqual(JSON.parse(out.data), { model: '@cf/openai/whisper-large-v3-turbo', bytes: 400, language: 'en', prompt: 'Dictation for a screenplay: Oskar, Junab.' })
  assert.equal((await send(new Uint8Array(400), 'de')).status, 400)
  assert.equal((await post('/v1/listen', '{}')).status, 400)
  assert.ok(!JSON.stringify(server.getLogs()).includes('Oskar'), 'Namen gehören nicht ins Protokoll')
})
test('ordnet Diktat mit dem kleinen Modell, ohne Ausweichangabe', async () => {
  next = (res) => sse(res, 'end_turn', JSON.stringify({ characters: [], scenes: [{ heading: scene.heading, synopsis: '', extras: [], props: [], lines: [{ type: 'dialogue', speaker: 'Lea', sure: false, note: '', text: 'Ja.' }], shots: [] }] }))
  const out = await (await post('/v1/ai/speak', { lang: 'de', instruction: 'ja' })).json()
  assert.equal(out.data.scenes[0].lines[0].speaker, 'LEA')
  const { body, headers } = calls[0]
  assert.equal(body.model, 'claude-haiku-5-5')
  assert.equal(body.fallbacks, undefined)
  assert.ok(!String(headers['anthropic-beta'] ?? '').includes('server-side-fallback'))
})
