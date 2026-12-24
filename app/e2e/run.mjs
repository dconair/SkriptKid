// Verhaltenstests im echten Browser. Aufruf: npm run build && npm run e2e
// Braucht Playwright samt Chromium (nicht Teil der Abhängigkeiten).
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const load = () => { for (const p of [import.meta.url, '/usr/lib/node_modules/', '/opt/node22/lib/node_modules/']) { try { return createRequire(p)('playwright') } catch { /* nächster Ort */ } } throw new Error('Playwright fehlt') }
const { chromium, devices } = load()
const root = fileURLToPath(new URL('..', import.meta.url))
const out = process.env.E2E_OUT ?? root + 'test-results/'
mkdirSync(out, { recursive: true })
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', ttf: 'font/ttf', wasm: 'application/wasm', json: 'application/json', jpg: 'image/jpeg' }
const server = createServer((req, res) => {
  const file = normalize(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html')
  try { const body = readFileSync(root + 'dist' + file); res.writeHead(200, { 'content-type': TYPES[file.split('.').pop()] ?? 'application/octet-stream' }).end(body) } catch { res.writeHead(404).end() }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const url = `http://127.0.0.1:${server.address().port}/`
// Ohne UTF-8-Locale kann Chromium unter Linux keine Umlaute in Dateinamen schreiben.
const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' }, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] })

const results = []
const ok = (cond, msg) => { if (!cond) throw new Error(msg) }
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}\n  erwartet ${JSON.stringify(b)}\n  bekommen ${JSON.stringify(a)}`)
// „2/3“ startet nur die zweite von drei Gruppen, jeder andere Text filtert nach dem Namen.
const part = process.argv[2]?.match(/^(\d+)\/(\d+)$/)
const only = part ? '' : process.argv[2]
let turn = 0
async function test(name, fn, opts = {}, init) {
  if (only && !name.includes(only)) return
  if (part && turn++ % Number(part[2]) !== Number(part[1]) - 1) return
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true, ...opts })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  if (init) await page.addInitScript(init)
  try {
    await page.goto(url)
    await page.waitForSelector('.ProseMirror')
    await fn(page)
    ok(!errors.length, 'Konsolenfehler: ' + errors.join(' | '))
    results.push(['ok', name])
  } catch (e) {
    await page.screenshot({ path: `${out}${name.replace(/[^\w]+/g, '-')}.png` }).catch(() => {})
    results.push(['FEHLER', name, e.message])
  } finally { await ctx.close() }
}
const lines = (page) => page.$$eval('.ProseMirror > .el', (els) => els.map((e) => [e.dataset.type, [...e.childNodes].filter((n) => !(n.classList?.contains('pagebreak'))).map((n) => n.textContent).join('')]))
const fresh = async (page) => {
  await page.click('.title')
  await page.click('text=Neues Skript')
  await page.fill('form input:not([type])', 'Probe')
  await page.click('text=Skript anlegen')
  await page.waitForSelector('.ProseMirror')
  await page.click('.ProseMirror .el')
}

await Promise.all([
  test('Tab und Enter führen durch die Elemente', async (page) => {
    await fresh(page)
    const k = page.keyboard
    await k.type('innen. küche'); await k.press('Tab'); await k.type('nacht'); await k.press('Enter')
    await k.type('Anna sucht den Schlüssel.'); await k.press('Tab')
    await k.type('anna'); await k.press('Tab'); await k.type('leise'); await k.press('Enter')
    await k.type('Er war doch hier.'); await k.press('Enter')
    await k.type('AUSSEN. Hof'); await k.press('Enter')
    same(await lines(page), [['scene', 'innen. küche – nacht'], ['action', 'Anna sucht den Schlüssel.'], ['character', 'anna'], ['parenthetical', '(leise)'], ['dialogue', 'Er war doch hier.'], ['scene', 'AUSSEN. Hof'], ['action', '']], 'Elementfolge')
    await page.waitForTimeout(250)
    same(await page.$$eval('.strips .place b', (b) => b.map((x) => x.textContent)), ['küche', 'Hof'], 'Streifen')
    ok((await page.textContent('.needs')).includes('Hof'), 'Bedarf zeigt die aktuelle Szene')
  }),
  test('Vorschläge ergänzen Figuren und Orte', async (page) => {
    await fresh(page)
    const k = page.keyboard
    await k.type('INNEN. Bahnhof – '); await page.waitForSelector('.menu'); await k.press('Enter')
    await k.press('Enter'); await k.press('Tab'); await k.type('Oskar'); await k.press('Enter'); await k.type('Hallo.'); await k.press('Enter')
    await k.press('Tab'); await k.type('O'); await page.waitForSelector('.menu'); await k.press('Enter')
    same((await lines(page)).map((l) => l[1]), ['INNEN. Bahnhof – TAG', 'Oskar', 'Hallo.', 'OSKAR'], 'Text nach Vorschlägen')
  }),
  test('Rückgängig, leere Zeile und Tastenkürzel', async (page) => {
    await fresh(page)
    const k = page.keyboard
    await k.type('INNEN. Flur'); await k.press('Enter'); await k.press('Enter')
    await page.waitForSelector('.menu >> text=Figur'); await k.press('ArrowDown'); await k.press('Enter')
    same((await lines(page)).at(-1), ['character', ''], 'Elementwahl')
    await k.press('Control+5'); same((await lines(page)).at(-1)[0], 'dialogue', 'Kürzel')
    await k.type('('); await k.type('kurz')
    same((await lines(page)).at(-1), ['parenthetical', '(kurz)'], 'Klammer von selbst')
    for (let i = 0; i < 12; i++) await k.press('Control+z')
    same(await lines(page), [['scene', '']], 'Alles zurückgenommen')
  }),
  test('Umbruch im Editor entspricht der Engine', async (page) => {
    // Langes Skript laden und jede sichtbare Zeile gegen das berechnete Raster prüfen.
    const words = 'Der Bus hält an der S-Bahn-Station – und Oskar, müde vom Warten, steigt nicht ein. Warum auch? Niemand weiß, wohin die Linie 9 fährt; vielleicht ans Meer/nach Hause.'.split(' ')
    let s = 3; const r = (n) => (s = (s * 48271) % 2147483647) % n
    const text = (n) => Array.from({ length: n }, () => words[r(words.length)]).join(' ')
    let src = 'INNEN. HALLE – TAG\n\n'
    for (let i = 0; i < 70; i++) src += i % 9 === 8 ? `INNEN. RAUM ${i} – NACHT\n\n` : i % 2 ? `OSKAR\n${text(20 + r(90))}\n\n` : `${text(10 + r(120))}\n\n`
    await page.click('.title')
    await page.setInputFiles('input[type=file]', { name: 'lang.fountain', mimeType: 'text/plain', buffer: Buffer.from(src) })
    await page.waitForSelector('.ProseMirror .pagebreak')
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(200)
    const measure = () => page.evaluate(() => {
      const root = document.querySelector('.ProseMirror'), em = parseFloat(getComputedStyle(root).fontSize), top = root.getBoundingClientRect().top
      const out = []
      const breaks = [...root.querySelectorAll('.pagebreak')]
      // Jede Seite muss exakt gleich hoch sein, sonst stimmt eine Zeilenzahl nicht.
      const gaps = breaks.map((b) => (b.querySelector('.pb-gap').getBoundingClientRect().top - top) / em)
      const page = gaps[0]
      gaps.forEach((g, i) => { const want = page + i * (page + 1.7); if (Math.abs(g - want) > 0.12) out.push(`Seite ${i + 1}: ${g.toFixed(2)} statt ${want.toFixed(2)}`) })
      return { out: out.slice(0, 5), pages: breaks.length + 1, height: page }
    })
    // Unter Last braucht die Ansicht etwas, bis Schrift und Breite feststehen.
    let bad = await measure()
    for (let i = 0; i < 20 && bad.out.length; i++) { await page.waitForTimeout(150); bad = await measure() }
    same(bad.out, [], 'Seitenhöhen')
    ok(bad.pages > 10, 'zu wenige Seiten: ' + bad.pages)
    ok(Math.abs(bad.height - 841.89 / 12) < 0.1, 'Blatthöhe entspricht nicht A4: ' + bad.height)
  }),
  test('Schreibmarke läuft über den Seitenumbruch', async (page) => {
    await page.click('.title')
    const src = 'INNEN. HALLE – TAG\n\n' + Array.from({ length: 24 }, (_, i) => `Absatz ${i}.`).join('\n\n') + '\n\n' + 'Das hier ist ein ziemlich langer Satz, der zwei Zeilen braucht, ganz sicher. '.repeat(8)
    await page.setInputFiles('input[type=file]', { name: 'x.fountain', mimeType: 'text/plain', buffer: Buffer.from(src) })
    await page.waitForSelector('.pagebreak')
    await page.click('.ProseMirror .el >> nth=22')
    const seen = new Set()
    for (let i = 0; i < 16; i++) { await page.keyboard.press('ArrowDown'); seen.add(await page.evaluate(() => { const s = getSelection(); const b = s.getRangeAt(0).getBoundingClientRect(); return Math.round(b.top) + ':' + s.focusOffset })) }
    ok(seen.size > 8, 'Marke bleibt hängen: ' + [...seen].join(' '))
    await page.keyboard.type('ENDE')
    ok((await lines(page)).some((l) => l[1].includes('ENDE')), 'Tippen nach dem Umbruch')
  }),
  test('Szenen lassen sich umsortieren', async (page) => {
    const names = () => page.$$eval('.strips .no', (n) => n.map((x) => x.parentElement.querySelector('b').textContent))
    const before = await names()
    await page.focus('.strips .strip >> nth=2'); await page.keyboard.press('Alt+ArrowUp'); await page.waitForTimeout(200)
    same(await names(), [before[0], before[2], before[1], ...before.slice(3)], 'Tastatur')
    const grip = await page.locator('.grip').nth(0).boundingBox(), last = await page.locator('.strips li').nth(5).boundingBox()
    await page.mouse.move(grip.x + 5, grip.y + 6); await page.mouse.down(); await page.mouse.move(grip.x + 5, last.y + last.height - 2, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(200)
    same((await names()).at(-1), before[0], 'Ziehen')
    await page.locator('.grip').nth(1).click(); await page.click('[aria-label$="nach oben"]'); await page.waitForTimeout(150)
    ok((await names())[0] !== before[2], 'Knöpfe verschieben nicht')
    await page.click('nav >> text=Storyboard')
    ok((await page.$$('.panel')).length === 16, 'Bilder bleiben an ihrer Szene')
  }),
  test('Ausschneiden nimmt das Storyboard mit, Kopieren nicht', async (page) => {
    const ids = () => page.$$eval('.ProseMirror .el-scene', (e) => e.map((x) => [x.textContent.replace(/\s+/g, ' ').slice(0, 24), x.dataset.id]))
    const before = await ids()
    const box = (n) => page.locator('.ProseMirror .el-scene').nth(n)
    await box(4).click(); await page.keyboard.press('Home'); await page.keyboard.down('Shift'); for (let i = 0; i < 40 && (await page.evaluate(() => !getSelection().toString().includes('trinken Tee.'))); i++) await page.keyboard.press('ArrowDown'); await page.keyboard.up('Shift')
    await page.keyboard.press('Control+x'); await page.keyboard.press('Control+End'); await page.keyboard.press('Enter'); await page.keyboard.press('Control+v'); await page.waitForTimeout(200)
    const after = await ids()
    same(after.filter((x) => x[0].startsWith('AUSSEN. DEICHSTRASSE')).map((x) => x[1]), [before[4][1]], 'Szene verliert ihre ID beim Ausschneiden')
    await box(0).click(); await page.keyboard.press('Home'); await page.keyboard.press('Shift+ArrowDown'); await page.keyboard.press('Control+c'); await page.keyboard.press('Control+End'); await page.keyboard.press('Enter'); await page.keyboard.press('Control+v'); await page.waitForTimeout(200)
    same((await ids())[0][1], before[0][1], 'Original muss seine ID behalten')
    const all = (await ids()).map((x) => x[1]); same(new Set(all).size, all.length, 'IDs doppelt')
  }),
  test('Zwischenablage: Doppelpunkte und Word', async (page) => {
    await fresh(page)
    const paste = (type, data) => page.evaluate(([t, d]) => { const dt = new DataTransfer(); dt.setData(t, d); document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })) }, [type, data])
    await paste('text/plain', 'Oskar: Wo warst du?\nTarek: Im Bus.')
    ok((await lines(page)).some((l) => l[1].includes('Tarek: Im Bus.')), 'Text verschluckt')
    await paste('text/html', '<p class=MsoNormal>Sie bleibt vor der Tür\nstehen, weil<br>\nes klopft.</p>')
    ok((await lines(page)).some((l) => l[1].includes('vor der Tür stehen, weil\nes klopft.')), 'Word-Umbrüche: ' + JSON.stringify(await lines(page)))
  }),
  test('Tastatur: Escape und Tab verlassen den Editor', async (page) => {
    const n = (await lines(page)).length
    await page.click('.ProseMirror .el >> nth=1'); await page.keyboard.press('Escape'); await page.keyboard.press('Tab')
    ok(await page.evaluate(() => !document.querySelector('.ProseMirror').contains(document.activeElement)), 'Fokus sitzt fest')
    same((await lines(page)).length, n, 'Skript wurde verändert')
  }),
  test('Vorschläge drängen sich nicht auf', async (page) => {
    await page.click('.title')
    await page.setInputFiles('input[type=file]', { name: 'x.fountain', mimeType: 'text/plain', buffer: Buffer.from('INNEN. X – TAG\n\nMAX\nHallo.\n\nMAXIMILIAN\nJa.\n\n' + 'Zeile.\n\n'.repeat(40)) })
    await page.waitForSelector('.pagebreak'); await page.click('.ProseMirror .el >> nth=-1'); await page.keyboard.press('Control+End'); await page.keyboard.press('Enter'); await page.keyboard.press('Tab')
    await page.keyboard.type('MA'); await page.waitForTimeout(80)
    const [m, s] = [await page.locator('.menu').boundingBox(), await page.locator('.scroller').boundingBox()]
    ok(m.y >= s.y && m.y + m.height <= s.y + s.height + 1, 'Menü liegt außerhalb')
    await page.keyboard.type('X'); await page.keyboard.press('Enter'); await page.keyboard.type('Nein.')
    same((await lines(page)).slice(-2), [['character', 'MAX'], ['dialogue', 'Nein.']], 'falsche Figur')
  }),
  test('Tablet: Reiter und Werkzeuge überdecken sich nicht', async (page) => {
    for (const width of [760, 820, 834, 900, 1024]) {
      await page.setViewportSize({ width, height: 1112 })
      const free = () => [...document.querySelectorAll('.top nav button')].every((x) => { const r = x.getBoundingClientRect(); return [r.left + 3, r.right - 3].every((px) => document.elementFromPoint(px, r.top + r.height / 2) === x) })
      await page.waitForFunction(free, null, { timeout: 3000 }).catch(() => { throw new Error(`Reiter verdeckt bei ${width}`) })
    }
  }, { hasTouch: true }),
  test('Löschen lässt sich zurücknehmen', async (page) => {
    await page.click('.title'); await page.click('[aria-label="Linie 9 löschen"]'); await page.waitForSelector('.toast')
    await page.click('text=Rückgängig'); await page.waitForSelector('text=Linie 9')
    await page.click('[aria-label="Linie 9 löschen"]'); await page.click('[aria-label^="Endgültig"]'); await page.waitForTimeout(150)
    await page.reload(); await page.waitForSelector('main')
    ok(!(await page.textContent('main')).includes('Linie 9'), 'nicht gelöscht')
  }),
  test('Speichern verliert nichts, wenn weitergetippt wird', async (page) => {
    await page.evaluate(() => { const put = IDBObjectStore.prototype.put; window.__slow = true; IDBObjectStore.prototype.put = function (...a) { const r = put.apply(this, a); if (this.name === 'projects') { const until = performance.now() + 120; const spin = () => { if (performance.now() < until) this.get('x').onsuccess = spin }; spin() } return r } })
    await page.click('.ProseMirror .el >> nth=1'); await page.keyboard.press('End')
    await page.keyboard.type(' Eins.'); await page.waitForTimeout(540); await page.keyboard.type(' Zwei.'); await page.waitForTimeout(1500)
    await page.reload(); await page.waitForSelector('.ProseMirror')
    ok((await lines(page))[1][1].includes('Eins. Zwei.'), 'letzte Eingabe fehlt: ' + (await lines(page))[1][1].slice(-40))
  }),
  test('Speichern übersteht das Neuladen', async (page) => {
    await page.click('.ProseMirror .el >> nth=1'); await page.keyboard.press('End'); await page.keyboard.type(' Regen.')
    await page.waitForTimeout(900); await page.reload(); await page.waitForSelector('.ProseMirror')
    ok((await lines(page))[1][1].includes('Regen.'), 'Text fehlt nach dem Neuladen')
  }),
  test('Export liefert lesbare Dateien', async (page) => {
    page.setDefaultTimeout(8000)
    for (const [label, ext, check] of [['Drehbuch als PDF', 'pdf', (b) => b.subarray(0, 5).toString() === '%PDF-'], ['Storyboard als PDF', 'pdf', (b) => b.length > 100000], ['Final Draft', 'fdx', (b) => b.toString().includes('<Paragraph Number="1" Type="Scene Heading"') || b.toString().includes('Type="Scene Heading"')], ['Fountain', 'fountain', (b) => b.toString().includes('.AUSSEN. HALTESTELLE')], ['Auszüge als Tabelle', 'csv', (b) => b.toString().includes('Thermoskanne')], ['Sicherung', 'json', (b) => JSON.parse(b.toString()).project.elements.length > 20]]) {
      if (!(await page.$('dialog[open]'))) await page.click('text=Exportieren')
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click(`dialog >> text=${label}`)]).catch(async () => { throw new Error(`${label}: ${await page.textContent('dialog')}`) })
      ok(dl.suggestedFilename().endsWith('.' + ext), dl.suggestedFilename())
      const chunks = []; for await (const c of await dl.createReadStream()) chunks.push(c)
      const buf = Buffer.concat(chunks)
      writeFileSync(out + label.replace(/\s+/g, '-') + '.' + ext, buf)
      ok(check(buf), label + ' hat falschen Inhalt')
    }
  }),
  test('Späte Antwort überschreibt nichts', async (page) => {
    await page.evaluate(() => { window.__delay = 1500 })
    await page.click('nav >> text=Storyboard'); await page.click('text=Mit Claude neu auflösen >> nth=0')
    await page.click('.title'); await page.click('text=Linie 9'); await page.waitForSelector('.ProseMirror')
    await page.click('.ProseMirror .el >> nth=1'); await page.keyboard.type('NEUERSATZ'); await page.waitForTimeout(2200)
    await page.reload(); await page.waitForSelector('.ProseMirror')
    ok((await lines(page))[1][1].includes('NEUERSATZ'), 'Text überschrieben')
  }, {}, mockClaude),
  test('Rückgängig nach dem Löschen behält neue Striche', async (page) => {
    const draw = async () => { const b = await page.locator('.pad').boundingBox(); await page.mouse.move(b.x + 100, b.y + 100); await page.mouse.down(); await page.mouse.move(b.x + 260, b.y + 180, { steps: 5 }); await page.mouse.up() }
    await page.click('nav >> text=Storyboard'); await page.click('.panel >> nth=1'); await page.click('dialog >> text=Löschen'); await page.waitForSelector('.toast')
    await page.click('.panel >> nth=0'); await draw(); await page.keyboard.press('Escape'); await page.click('.toast >> text=Rückgängig')
    ok((await page.$$('section[data-scene] >> nth=0 >> .panel')).length === 5, 'Bild fehlt')
    ok((await page.$eval('.panel svg > path:last-child', (x) => x.getAttribute('stroke-width'))) === '3', 'Strich verloren')
  }),
  test('Fällt die Stimme aus, läuft das Animatic dort weiter', async (page) => {
    await page.evaluate(() => { window.__failText = 'Tarek? Bist' })
    await page.click('nav >> text=Storyboard'); await page.click('[aria-label="Szene 2 abspielen"]')
    await page.waitForSelector('text=läuft stumm weiter', { timeout: 20000 }); await page.waitForTimeout(150)
    ok(!(await page.textContent('.sub')).includes('Der sitzt da'), 'springt zurück: ' + (await page.textContent('.sub')))
  }, {}, mockClaude),
  test('Ein beschädigtes Skript versperrt die App nicht', async (page) => {
    await page.evaluate(() => new Promise((done) => { const r = indexedDB.open('skriptkid'); r.onsuccess = () => { const t = r.result.transaction('projects', 'readwrite').objectStore('projects'); t.getAll().onsuccess = (e) => { const p = e.target.result[0]; p.shots = Object.fromEntries(Object.entries(p.shots).map(([k, v]) => [k, v.map((s) => ({ ...s, size: 'kaputt', image: undefined }))])); t.put(p).onsuccess = done } } }))
    page.removeAllListeners('console'); page.removeAllListeners('pageerror')
    await page.reload(); await page.waitForSelector('text=lässt sich nicht anzeigen')
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=Als Datei sichern')]); ok(dl.suggestedFilename().endsWith('.json'), 'keine Sicherung')
    await page.click('text=Zu allen Skripten'); await page.click('text=Neues Skript'); await page.click('text=Skript anlegen'); await page.waitForSelector('.ProseMirror')
  }),
  test('Zeichnen auf dem Bild', async (page) => {
    await page.click('nav >> text=Storyboard'); await page.click('.panel >> nth=0')
    const b = await page.locator('.pad').boundingBox()
    await page.mouse.move(b.x + 100, b.y + 100); await page.mouse.down(); await page.mouse.move(b.x + 260, b.y + 180, { steps: 8 }); await page.mouse.up()
    const strokes = () => page.$$eval('.pad svg > path:last-child', (p) => p[0]?.getAttribute('stroke-width'))
    same(await strokes(), '3', 'Strich fehlt')
    await page.click('[aria-label="Letzten Strich zurücknehmen"]')
    ok(await page.isDisabled('[aria-label="Letzten Strich zurücknehmen"]'), 'Rücknahme')
    await page.click('dialog >> text=Vogelperspektive', { trial: true }).catch(() => {})
    await page.selectOption('dialog select >> nth=0', 'vogel')
    await page.keyboard.press('Escape')
    ok(!(await page.$('dialog[open]')), 'Dialog bleibt offen')
  }),
  test('Claude schreibt eine Szene, die man prüft und übernimmt', async (page) => {
    await page.click('.switch >> text=Schreiben'); await page.click('.modes >> text=Erfinden')
    await page.fill('#desc', 'Zwei Brüder reparieren nachts ein Radio.')
    await page.click('button.main:text-is("Szene schreiben")')
    await page.waitForSelector('text=Ins Skript übernehmen')
    const t = await page.textContent('.result')
    for (const x of ['INNEN. WERKSTATT – NACHT', 'KARIM', 'Radio', 'ohne Dialog', 'neu']) ok(t.includes(x), 'fehlt: ' + x)
    await page.click('text=Ins Skript übernehmen'); await page.waitForTimeout(400)
    const all = await lines(page)
    ok(all.some((l) => l[1] === 'INNEN. WERKSTATT – NACHT'), 'Szene fehlt im Skript')
    same(await page.$$eval('.strips .place b', (b) => b.map((x) => x.textContent)).then((b) => b[1]), 'WERKSTATT', 'steht hinter der aktuellen Szene')
    const needs = await page.textContent('.needs')
    ok(needs.includes('KARIM') && needs.includes('Lötkolben') && needs.includes('JONAS'), 'Bedarf: ' + needs)
    const calls = await page.evaluate(() => window.__calls)
    ok(calls.length === 1 && calls[0].includes('Bekannte Figuren: ') && calls[0].includes('OSKAR'), 'Kontext fehlt im Auftrag')
  }, {}, mockClaude),
  test('Stelle überarbeiten bietet zwei Fassungen', async (page) => {
    await page.click('.ProseMirror .el-dialogue >> nth=0')
    await page.click('.switch >> text=Schreiben'); await page.click('.modes >> text=Überarbeiten')
    await page.click('text=Kürzer'); await page.waitForSelector('text=B übernehmen'); await page.click('text=B übernehmen'); await page.waitForTimeout(300)
    ok((await lines(page)).some((l) => l[0] === 'dialogue' && l[1] === 'Gleich.'), 'Fassung B fehlt')
    await page.click('[aria-label="Rückgängig"]')
    ok((await lines(page)).some((l) => l[1].startsWith('Zwei Minuten.')), 'Rückgängig holt das Original nicht zurück')
    await page.click('nav >> text=Storyboard')
    ok(!(await page.textContent('.wrap')).includes('gibt es nicht mehr'), 'Bild hat seine Skriptstelle verloren')
  }, {}, mockClaude),
  test('Animatic spricht die Dialoge in Bildern', async (page) => {
    await page.click('nav >> text=Storyboard'); await page.click('[aria-label="Szene 2 abspielen"]')
    await page.waitForFunction(() => window.__spoken?.length >= 3, null, { timeout: 20000 })
    const spoken = await page.evaluate(() => window.__spoken)
    ok(spoken[0].text === 'Der sitzt da schon wieder.', 'erste Zeile: ' + spoken[0].text)
    ok(new Set(spoken.map((s) => s.voice)).size >= 2, 'Figuren haben dieselbe Stimme')
    ok((await page.textContent('.sub')).length > 3, 'Untertitel fehlt')
    await page.keyboard.press('Escape')
  }, {}, mockClaude),
  test('Einsprechen: Geratenes zuordnen, zwei Szenen in einem Schritt', async (page) => {
    await page.click('.switch >> text=Schreiben')
    await page.fill('#talk', 'Nachts in der Werkstatt …'); await page.click('text=Als Skript ordnen'); await page.waitForSelector('.take')
    ok((await page.textContent('.check')).startsWith('1 Replik ist geraten'), 'Hinweis: ' + (await page.textContent('.check')))
    await page.click('.cue button.unsure'); await page.click('.pick >> text=OSKAR')
    ok(!(await page.$('.cue button.unsure')), 'Markierung bleibt')
    ok((await page.textContent('.check')).startsWith('Alle Repliken'), 'Hinweis nach der Zuordnung')
    const before = (await lines(page)).length
    await page.click('text=Ins Skript übernehmen'); await page.waitForTimeout(300)
    const all = await lines(page), at = all.findIndex((l) => l[1] === 'INNEN. WERKSTATT – NACHT')
    same(all.slice(at, at + 9), [['scene', 'INNEN. WERKSTATT – NACHT'], ['action', 'MIRA (35) räumt auf.'], ['character', 'MIRA'], ['dialogue', 'Du bist zu spät.'], ['character', 'OSKAR'], ['parenthetical', '(leise)'], ['dialogue', 'Der Zug.'], ['scene', 'INNEN. HOF – NACHT'], ['character', 'BEN']], 'Skript')
    await page.click('nav >> text=Auszüge')
    ok((await page.inputValue('[aria-label="Aussehen von MIRA"]')) === '35, sehr geordnet', 'Beschreibung fehlt in den Auszügen')
    await page.click('nav >> text=Skript'); await page.click('[aria-label="Rückgängig"]')
    same((await lines(page)).length, before, 'ein Schritt zurück nimmt alles zurück')
  }, {}, mockClaude),
  test('Einsprechen ohne Ort führt die aktuelle Szene weiter', async (page) => {
    await page.click('.strips .strip >> nth=1'); await page.waitForTimeout(150)
    await page.click('.switch >> text=Schreiben')
    const scenes = await page.$$eval('.strips .no', (n) => n.length)
    await page.fill('#talk', 'OHNE ORT'); await page.click('text=Als Skript ordnen'); await page.waitForSelector('.take')
    ok((await page.textContent('.paper h3')).includes('Weiter in Szene 2'), 'Überschrift')
    await page.click('text=Ins Skript übernehmen'); await page.waitForTimeout(300)
    same(await page.$$eval('.strips .no', (n) => n.length), scenes, 'keine neue Szene')
    const all = await lines(page), i = all.findIndex((l) => l[1] === 'Du bist zu spät.')
    ok(all.slice(0, i).filter((l) => l[0] === 'scene').length === 2, 'steht nicht am Ende von Szene 2')
    await page.click('nav >> text=Storyboard')
    const shots = () => page.locator('[data-scene]').nth(1).locator('li').count()
    same(await shots(), 5, 'Bild angehängt')
    await page.click('nav >> text=Skript'); await page.click('[aria-label="Rückgängig"]'); await page.click('nav >> text=Storyboard')
    same(await shots(), 4, 'Rückgängig nimmt auch das Bild zurück')
    await page.click('nav >> text=Skript'); await page.click('[aria-label="Wiederholen"]'); await page.click('nav >> text=Storyboard')
    same(await shots(), 5, 'Wiederholen bringt es wieder')
  }, {}, mockClaude),
  test('Eingesprochenes übersteht Wechsel und Neustart, leeres Skript bekommt eine Szene', async (page) => {
    await fresh(page)
    await page.click('.switch >> text=Schreiben'); await page.fill('#talk', 'OHNE ORT')
    await page.click('.modes >> text=Überarbeiten'); await page.click('.modes >> text=Einsprechen'); same(await page.inputValue('#talk'), 'OHNE ORT', 'nach Moduswechsel')
    await page.click('nav >> text=Storyboard'); await page.click('nav >> text=Skript'); same(await page.inputValue('#talk'), 'OHNE ORT', 'nach Ansichtswechsel')
    await page.waitForTimeout(700); await page.reload(); await page.waitForSelector('.ProseMirror'); await page.click('.switch >> text=Schreiben'); same(await page.inputValue('#talk'), 'OHNE ORT', 'nach Neustart')
    await page.click('text=Als Skript ordnen'); await page.waitForSelector('.take'); await page.click('nav >> text=Storyboard'); await page.click('nav >> text=Skript')
    ok(await page.$('.take'), 'Vorschlag ist nach dem Wechsel weg')
    await page.click('text=Ins Skript übernehmen'); await page.waitForTimeout(300)
    same((await lines(page))[0][0], 'scene', 'Szene fehlt'); same(await page.$$eval('.strips .no', (n) => n.length), 1, 'Streifen')
    await page.click('nav >> text=Storyboard'); same(await page.$$eval('.panel', (n) => n.length), 1, 'Bild fehlt')
  }, {}, mockClaude),
  test('Einsprechen geht auch ohne Claude', async (page) => {
    await page.click('.switch >> text=Schreiben')
    await page.fill('#talk', 'Juna sagt bist du noch da und dann Tarek antwortet ja klar'); await page.click('text=Als Skript ordnen'); await page.waitForSelector('.take')
    same(await page.$$eval('.cue > button', (b) => b.map((x) => x.textContent.trim())), ['JUNA', 'TAREK'], 'Namen')
    await page.click('text=Ins Skript übernehmen'); await page.waitForTimeout(200)
    ok((await lines(page)).some((l) => l[1] === 'Bist du noch da.'), 'Replik fehlt')
  }),
  test('Server: Bilder zeichnen, eigene Bilder bleiben, Diktat wächst mit', async (page) => {
    const seen = { image: [], ai: [], listen: [] }
    let slow = 0
    await page.route('https://server.test/**', async (route) => {
      const r = route.request(), path = new URL(r.url()).pathname
      if (slow) await new Promise((go) => setTimeout(go, slow))
      if (r.headers().authorization !== 'Bearer ' + 'z'.repeat(24)) return route.fulfill({ status: 401, json: { ok: false, error: 'Code falsch' } })
      if (path === '/v1/listen') { seen.listen.push([r.url(), r.postDataBuffer().subarray(0, 4).toString()]); return route.fulfill({ json: { ok: true, data: 'Juna sagt hallo.' } }) }
      const b = r.postDataJSON()
      if (path === '/v1/image') { seen.image.push(b); return route.fulfill({ json: { ok: true, data: await page.evaluate(([w, h]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, w, h); return c.toDataURL('image/jpeg') }, b.kind === 'figur' ? [448, 448] : [1024, 576]) } }) }
      if (path === '/v1/ai/speak') return route.fulfill({ json: { ok: true, data: { characters: [], scenes: [{ heading: { place: 'INT', location: '', sub: '', time: '' }, lines: [{ type: 'dialogue', speaker: 'JUNA', sure: true, note: '', text: b.instruction.includes('hallo') ? 'Hallo.' : 'fehlt' }], shots: [] }] } } })
      seen.ai.push([path, b])
      return route.fulfill({ json: { ok: true, data: { looks: b.shots.flatMap((s) => s.names).map((name) => ({ name, look: 'erfunden' })), pictures: b.shots.map((s, i) => `Picture ${i}.`) } } })
    })
    await page.click('[aria-label="Skript und Verbindung einstellen"]')
    await page.fill('input[type=url]', 'https://server.test'); await page.fill('input[type=password]', 'z'.repeat(24)); await page.click('text=Verbinden'); await page.waitForSelector('text=Verbindung gespeichert'); await page.keyboard.press('Escape')
    await page.click('.title'); await page.setInputFiles('input[type=file]', { name: 'a.fountain', mimeType: 'text/plain', buffer: Buffer.from('INNEN. BÜRO – TAG\n\nLENA (30), rote Locken, tippt.\n\nLENA\nFertig.\n\nSie geht.\n') }); await page.waitForSelector('.ProseMirror')
    await page.click('nav >> text=Storyboard'); await page.click('text=Bilder aus dem Skript ableiten')
    const own = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
    await page.click('.panel >> nth=2'); await page.setInputFiles('dialog input[type=file]', { name: 'x.png', mimeType: 'image/png', buffer: own }); await page.waitForSelector('text=Bild tauschen'); await page.keyboard.press('Escape')
    const count = await page.$$eval('.panel', (p) => p.length)
    await page.click('text=Bilder zeichnen lassen'); await page.waitForSelector('text=Neu zeichnen lassen', { timeout: 8000 })
    same(seen.ai.length, 1, 'eine Anfrage an Claude')
    same(seen.ai[0][1].people, [{ name: 'LENA', about: 'LENA (30), rote Locken, tippt.' }], 'Aussehen vom ersten Auftritt')
    same(seen.image.filter((x) => x.kind === 'figur').length, 1, 'ein Figurenbild')
    const drawn = seen.image.filter((x) => x.kind === 'bild')
    same(drawn.length, count - 1, 'gezeichnete Bilder ohne das eigene')
    ok(drawn.filter((x) => x.size !== 'totale' && x.people.length).every((x) => x.refs[0]?.name === 'LENA'), 'Vorlage fehlt')
    await page.click('text=Neu zeichnen lassen'); await page.waitForTimeout(200); await page.waitForSelector('text=Neu zeichnen lassen')
    same(seen.image.filter((x) => x.kind === 'bild').length, 2 * (count - 1), 'eigenes Bild bleibt auch beim zweiten Mal')
    // Bilder überstehen den Neustart, obwohl sie getrennt gespeichert sind
    const pictures = () => page.$$eval('.panel image', (i) => i.map((x) => x.getAttribute('href').length))
    const had = await pictures(); same(had.length, count, 'Bilder in der Ansicht')
    await page.waitForTimeout(800); await page.reload(); await page.waitForSelector('.ProseMirror'); await page.click('nav >> text=Storyboard'); await page.waitForSelector('.panel')
    same(await pictures(), had, 'Bilder nach dem Neustart')
    // Ein Foto, das während des Zeichnens dazukommt, bleibt
    slow = 500
    await page.click('text=Neu zeichnen lassen'); await page.click('.panel >> nth=1'); await page.setInputFiles('dialog input[type=file]', { name: 'x.png', mimeType: 'image/png', buffer: own }); await page.waitForTimeout(200)
    const mine = await page.$eval('dialog .pad image', (i) => i.getAttribute('href')); await page.keyboard.press('Escape')
    await page.waitForSelector('text=Neu zeichnen lassen', { timeout: 8000 })
    same((await page.$$eval('.panel image', (i) => i.map((x) => x.getAttribute('href'))))[1] === mine, true, 'Foto während des Zeichnens überschrieben')
    // Der letzte Satz ist noch unterwegs, wenn schon geordnet wird
    await page.click('nav >> text=Skript'); await page.click('.switch >> text=Schreiben'); await page.click('.row >> text=Einsprechen')
    await page.waitForTimeout(3500); await page.click('text=Als Skript ordnen'); await page.waitForSelector('.take', { timeout: 9000 })
    ok((await page.textContent('.paper')).includes('Hallo.'), 'letzter Satz fehlt')
    same(seen.listen[0][1], 'RIFF', 'Tonformat')
    ok(seen.listen[0][0].includes('lang=de') && seen.listen[0][0].includes('LENA'), 'Namen als Hilfe: ' + seen.listen[0][0])
  }),
  test('Stimmen: echtes Modell spricht Deutsch und Englisch', async (page) => {
    await page.click('.title'); await page.setInputFiles('input[type=file]', { name: 's.fountain', mimeType: 'text/plain', buffer: Buffer.from('INNEN. BAR – TAG\n\nKATE\nAre you open?\n\nEMRE\nNoch nicht.\n') }); await page.waitForSelector('.ProseMirror')
    await page.evaluate(() => { window.__clips = []; const make = AudioContext.prototype.createBuffer; AudioContext.prototype.createBuffer = function (...a) { const b = make.apply(this, a); const put = b.copyToChannel.bind(b); b.copyToChannel = (d, c) => { let sum = 0; for (const x of d) sum += x * x; window.__clips.push([b.duration, Math.sqrt(sum / d.length)]); put(d, c) }; return b } })
    await page.click('nav >> text=Storyboard'); await page.click('text=Bilder aus dem Skript ableiten'); await page.click('[aria-label="Szene 1 abspielen"]')
    await page.waitForFunction(() => window.__clips.length === 2, null, { timeout: 60000 })
    for (const [seconds, loud] of await page.evaluate(() => window.__clips)) ok(seconds > 0.5 && seconds < 4 && loud > 0.03, `Ton unplausibel: ${seconds} s, Pegel ${loud}`)
    ok(!(await page.$('.note[role=alert]')), 'Fehlermeldung im Animatic')
  }),
  test('Telefon: schreiben, wechseln, beschreiben', async (page) => {
    await page.tap('.ProseMirror .el >> nth=1')
    await page.tap('.types >> text=Figur')
    same((await lines(page))[1][0], 'character', 'Elementleiste')
    await page.tap('.types >> text=Handlung')
    for (const t of ['Szenen', 'Storyboard', 'Auszüge', 'Skript']) await page.tap(`.bottom >> text=${t}`)
    await page.tap('text=Beschreiben'); await page.waitForSelector('#talk')
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Seite ist breiter als das Telefon')
  }, { ...devices['iPhone 15'], reducedMotion: 'reduce' }, mockClaude),
])

/** Nachgebaute Claude-Umgebung: feste Antworten, keine Netzaufrufe, keine Kosten. */
function mockClaude() {
  window.__calls = []; window.__spoken = []
  const scene = {
    heading: { place: 'INT', location: 'Werkstatt', sub: '', time: 'Nacht' }, synopsis: 'Zwei Brüder hören ihren Vater.',
    characters: [{ name: 'KARIM', description: '40, ruhig', speaks: true }, { name: 'JONAS', description: '35', speaks: false }], extras: [], props: ['Radio', 'Lötkolben'],
    elements: [{ type: 'action', text: 'KARIM (40) lötet. JONAS (35) hält die Lampe.' }, { type: 'character', text: 'KARIM' }, { type: 'dialogue', text: 'Ruhig.' }],
    shots: [{ size: 'halbtotale', angle: 'normal', move: 'fest', figures: [{ name: 'KARIM', side: 'links', facing: 'rechts', pose: 'sitzt' }], set: ['tisch', 'lampe'], caption: 'Werkbank', covers: [0] }, { size: 'gross', angle: 'normal', move: 'fest', figures: [{ name: 'KARIM', side: 'mitte', facing: 'kamera', pose: 'sitzt' }], set: [], caption: 'Karim', covers: [1, 2] }],
  }
  const rewrite = { variants: ['Zwei Minuten.', 'Gleich.'].map((text, i) => ({ note: 'Ansatz ' + i, elements: [{ type: 'character', text: 'OSKAR' }, { type: 'parenthetical', text: '(zur Thermoskanne)' }, { type: 'dialogue', text }] })) }
  const line = (speaker, text, sure = true, note = '') => ({ type: speaker ? 'dialogue' : 'action', speaker, sure, note, text })
  const heading = (location) => ({ place: 'INT', location, sub: '', time: location ? 'NACHT' : '' })
  const take = (location) => ({
    characters: [{ name: 'MIRA', description: '35, sehr geordnet', speaks: true, pitch: 'hoch' }, { name: 'BEN', description: '28', speaks: true, pitch: 'tief' }],
    scenes: [
      { heading: heading(location), synopsis: 'Zwei Geschwister.', extras: [], props: ['Plane'], lines: [line('', 'MIRA (35) räumt auf.'), line('MIRA', 'Du bist zu spät.'), line('BEN', 'Der Zug.', false, 'leise')], shots: [{ size: 'nah', angle: 'normal', move: 'fest', figures: [{ name: 'BEN', side: 'mitte', facing: 'kamera', pose: 'steht' }], set: [], caption: 'Ben', covers: [2] }] },
      ...(location ? [{ heading: heading('Hof'), synopsis: '', extras: [], props: [], lines: [line('BEN', 'Weg hier.')], shots: [] }] : []),
    ],
  })
  const sample = async () => {}
  sample.json = async (input) => {
    window.__calls.push(input); await new Promise((r) => setTimeout(r, window.__delay ?? 60))
    if (input.includes('Ordne das Diktat')) return take(input.includes('OHNE ORT') ? '' : 'Werkstatt')
    return input.includes('Überarbeite die Stelle') ? rewrite : scene
  }
  // Nachbau der Stimmen: antwortet sofort mit einem kurzen Ton und merkt sich, was gesprochen wurde.
  window.Worker = class {
    postMessage(m) {
      const reply = (data) => setTimeout(() => this.onmessage?.({ data }), 5)
      if (m.kind === 'load') { reply({ kind: 'progress', share: 1 }); reply({ kind: 'ready' }); return }
      if (window.__failText && m.text.startsWith(window.__failText)) { reply({ kind: 'error', id: m.id, message: 'Die Stimme ist ausgefallen.' }); return }
      window.__spoken.push(m)
      reply({ kind: 'clip', id: m.id, audio: new Float32Array(6000).fill(0.01), rate: 44100 })
    }
    terminate() {}
  }
  window.claude = { use: async (n) => ({ sample })[n] ?? null }
}

await browser.close()
server.close()
for (const [s, n, m] of results) console.log(s.padEnd(7), n, m ? '\n        ' + m.split('\n').slice(0, 6).join('\n        ') : '')
process.exit(results.some((r) => r[0] !== 'ok') ? 1 : 0)
