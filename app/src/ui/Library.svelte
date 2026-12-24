<script lang="ts">
  import { FORMATS } from '../core/format'
  import { importFile, newProject } from '../core/project'
  import { loadSample } from '../platform/sample'
  import type { FormatId, Lang, Project } from '../core/types'
  import { onDestroy } from 'svelte'
  import { deleteProject, listProjects, saveProject } from '../state/db'
  import Icon from './Icon.svelte'
  import { reveal } from './motion'

  let { onopen }: { onopen: (p: Project) => void } = $props()
  let list = $state.raw<Project[] | null>(null)
  let creating = $state(false)
  let title = $state('')
  let format = $state<FormatId>('a4')
  let lang = $state<Lang>('de')
  let error = $state('')
  /** Ausgeblendet, aber noch gespeichert. Endgültig gelöscht wird erst, wenn der Hinweis geschlossen ist. */
  let removed = $state.raw<Project[]>([])
  let undoButton = $state<HTMLButtonElement>()

  const load = async () => { try { list = await listProjects() } catch { list = []; error = 'Die gespeicherten Skripte lassen sich nicht lesen.' } }
  void load()
  const date = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

  async function create(e: SubmitEvent) {
    e.preventDefault()
    const p = newProject({ title: title.trim() || 'Ohne Titel', format, lang })
    await saveProject(p)
    onopen(p)
  }
  // Wer weiterarbeitet, bestätigt damit das Löschen.
  onDestroy(() => void purge())
  async function open(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    error = ''
    // Sicherungen enthalten Bilder und dürfen groß sein, reine Skripttexte sind es nie.
    const limit = /\.(?:json|skriptkid)$/i.test(file.name) ? 500 : 20
    if (file.size > limit * 1e6) { error = `Diese Datei ist größer als ${limit} MB.`; return }
    // Erst öffnen, dann speichern: Was sich nicht öffnen lässt, landet nicht in der Liste.
    try { const p = importFile(file.name, await file.text()); onopen(p); await saveProject(p) } catch (x) { error = (x as Error).message }
  }
  const visible = $derived(list?.filter((p) => !removed.includes(p)) ?? [])
  function remove(p: Project) { removed = [...removed, p]; setTimeout(() => undoButton?.focus()) }
  async function purge() { const gone = removed; removed = []; list = list?.filter((p) => !gone.includes(p)) ?? null; for (const p of gone) await deleteProject(p.id) }
  async function sample() { const p = await loadSample(); await saveProject(p); onopen(p) }
</script>

<main>
  <header>
    <h1>SkriptKid</h1>
    <div class="row">
      <button class="btn main" onclick={() => (creating = !creating)} aria-expanded={creating}>Neues Skript</button>
      <label class="btn">Datei öffnen<input class="sr" type="file" accept=".fountain,.fdx,.txt,.json,.skriptkid,text/plain,application/json,application/xml" onchange={open} /></label>
    </div>
  </header>
  {#if error}<p class="error" role="alert">{error}</p>{/if}

  {#if creating}
    <form onsubmit={create} {@attach reveal()}>
      <!-- svelte-ignore a11y_autofocus -->
      <label><span class="label">Titel</span><input bind:value={title} autofocus /></label>
      <fieldset><legend class="label">Seitenformat</legend>
        {#each Object.values(FORMATS) as f (f.id)}<label class="opt"><input type="radio" name="format" value={f.id} bind:group={format} /><span><b>{f.label}</b><span class="quiet">{f.detail}</span></span></label>{/each}
      </fieldset>
      <fieldset><legend class="label">Sprache des Skripts</legend>
        <label class="opt"><input type="radio" name="lang" value="de" bind:group={lang} /><span><b>Deutsch</b><span class="quiet">INNEN., AUSSEN., TAG, NACHT</span></span></label>
        <label class="opt"><input type="radio" name="lang" value="en" bind:group={lang} /><span><b>Englisch</b><span class="quiet">INT., EXT., DAY, NIGHT</span></span></label>
      </fieldset>
      <button class="btn main">Skript anlegen</button>
    </form>
  {/if}

  {#if list}
    <ul {@attach reveal({ children: 'li' })}>
      {#each visible as p (p.id)}
        <li><button class="open" onclick={() => onopen(p)}><b>{p.title}</b><span class="quiet">{p.sample ? 'Beispielskript' : date.format(p.updatedAt)}</span></button>
          <button class="icon" aria-label="{p.title} löschen" onclick={() => remove(p)}><Icon name="trash" size={20} /></button></li>
      {/each}
    </ul>
    {#if !visible.length && !creating}<p>Noch kein Skript. Leg ein neues an, öffne eine Fountain- oder Final-Draft-Datei, oder <button class="link" onclick={sample}>sieh dir das Beispiel an</button>.</p>
    {:else if !visible.some((p) => p.sample)}<p><button class="link" onclick={sample}>Beispielskript laden</button></p>{/if}
  {/if}
  {#if removed.length}
    <div class="toast" role="status">{removed.length === 1 ? `„${removed[0]!.title.slice(0, 28)}“ gelöscht` : `${removed.length} Skripte gelöscht`}<button bind:this={undoButton} onclick={() => (removed = [])}>Rückgängig</button><button class="icon" aria-label="Endgültig löschen und Hinweis schließen" onclick={purge}><Icon name="close" size={18} /></button></div>
  {/if}
</main>

<style>
  main { height: 100%; overflow-y: auto; padding: max(48px, env(safe-area-inset-top)) max(24px, (100vw - 760px) / 2) 60px; }
  header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: end; gap: 20px; margin-bottom: 32px; }
  h1 { font-size: clamp(40px, 7vw, 60px); letter-spacing: -.02em; line-height: .95; }
  .row { display: flex; gap: 8px; }
  form { display: grid; gap: 18px; background: var(--panel); padding: 22px; margin-bottom: 28px; justify-items: start; }
  form > label, fieldset { width: 100%; }
  fieldset { border: 0; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 6px; }
  legend { padding: 0; }
  .opt { display: flex; gap: 12px; align-items: center; padding: 10px 12px; background: var(--raised); min-height: 56px; }
  .opt input { width: 20px; height: 20px; accent-color: var(--ink); flex: none; }
  .opt span span { display: block; }
  li { display: flex; align-items: center; border-top: 1px solid var(--rule); }
  li:last-child { border-bottom: 1px solid var(--rule); }
  .open { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 20px; padding: 18px 8px 18px 0; }
  .open b { font-size: 22px; }
  .open:hover b { text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 4px; }
  .link { text-decoration: underline; text-underline-offset: 3px; }
  p { margin-top: 18px; }
  label.btn:focus-within { outline: 2.5px solid var(--red); outline-offset: 2px; }
</style>
