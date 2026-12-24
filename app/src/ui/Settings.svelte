<script lang="ts">
  import { onMount } from 'svelte'
  import { FORMATS } from '../core/format'
  import { loadConnection, saveConnection } from '../platform/ai'
  import type { Session } from '../state/session.svelte'
  import Icon from './Icon.svelte'

  let { session, aiLabel, onclose, onai }: { session: Session; aiLabel: string; onclose: () => void; onai: () => void } = $props()
  let dialog: HTMLDialogElement
  let url = $state('')
  let token = $state('')
  let hasConnection = $state(false)
  let note = $state('')

  onMount(() => {
    dialog.showModal()
    void loadConnection().then((c) => { if (c) { url = c.url; token = c.token; hasConnection = true } })
  })
  const edit = (key: 'title' | 'author' | 'contact' | 'draft', v: string) => { session[key] = v; session.touch() }
  async function connect(e: SubmitEvent) {
    e.preventDefault()
    let u: URL
    try { u = new URL(url.trim()) } catch { note = 'Das ist keine vollständige Adresse. Sie beginnt mit https://'; return }
    if (u.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) { note = 'Die Adresse muss mit https:// beginnen, sonst geht dein Skript unverschlüsselt durchs Netz.'; return }
    await saveConnection({ url: u.href.replace(/\/+$/, ''), token: token.trim() })
    hasConnection = true
    note = 'Verbindung gespeichert.'
    onai()
  }
  async function disconnect() { await saveConnection(null); url = token = ''; hasConnection = false; note = 'Verbindung entfernt.'; onai() }
</script>

<dialog class="dialog" bind:this={dialog} {onclose} aria-labelledby="set-t">
  <header><h2 id="set-t">Skript und Verbindung</h2><button class="icon" aria-label="Schließen" onclick={() => dialog.close()}><Icon name="close" /></button></header>
  <div class="grid">
    <label><span class="label">Titel</span><textarea rows="1" value={session.title} oninput={(e) => edit('title', e.currentTarget.value)}></textarea></label>
    <label><span class="label">Autorin oder Autor</span><input value={session.author} oninput={(e) => edit('author', e.currentTarget.value)} /></label>
    <label><span class="label">Fassung</span><input value={session.draft} placeholder="2. Fassung, 14. Januar" oninput={(e) => edit('draft', e.currentTarget.value)} /></label>
    <label><span class="label">Kontakt fürs Titelblatt</span><textarea rows="2" value={session.contact} oninput={(e) => edit('contact', e.currentTarget.value)}></textarea></label>
    <label><span class="label">Seitenformat</span><select value={session.format} onchange={(e) => { session.format = e.currentTarget.value as typeof session.format; session.applyOptions(); session.refresh() }}>{#each Object.values(FORMATS) as f (f.id)}<option value={f.id}>{f.label}</option>{/each}</select></label>
    <label><span class="label">Sprache des Skripts</span><select value={session.lang} onchange={(e) => { session.lang = e.currentTarget.value as typeof session.lang; session.applyOptions(); session.refresh() }}><option value="de">Deutsch</option><option value="en">Englisch</option></select></label>
    <label class="check"><input type="checkbox" checked={session.sceneNumbers} onchange={(e) => { session.sceneNumbers = e.currentTarget.checked; session.applyOptions(); session.refresh() }} /> Szenennummern am Rand drucken</label>
  </div>
  <form onsubmit={connect}>
    <h3>Euer Server</h3>
    <p class="quiet">{aiLabel}</p>
    <label><span class="label">Adresse eures Servers</span><input type="url" bind:value={url} placeholder="https://" autocomplete="off" /></label>
    <label><span class="label">Zugangscode</span><input type="password" bind:value={token} autocomplete="off" /></label>
    <p class="quiet">Er verbindet die App mit Claude und zeichnet die Storyboard-Bilder. Trag hier den Zugangscode ein, den ihr selbst vergebt, nie den API-Schlüssel. Texte für Claude gehen an Anthropic, Bilder und Diktat an Cloudflare. Euer Server speichert davon nichts.</p>
    {#if note}<p role="status"><b>{note}</b></p>{/if}
    <div class="row"><button class="btn main" disabled={!url.trim() || !token.trim()}>Verbinden</button>{#if hasConnection}<button type="button" class="btn" onclick={disconnect}>Trennen</button>{/if}</div>
  </form>
</dialog>

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; }
  .check { display: flex; align-items: center; gap: 10px; grid-column: 1 / -1; min-height: 40px; }
  .check input { width: 20px; height: 20px; accent-color: var(--ink); }
  form { display: grid; gap: 12px; margin-top: 22px; padding-top: 20px; border-top: 1px solid var(--rule); }
  h3 { font-size: 18px; }
  .row { display: flex; gap: 8px; }
</style>
