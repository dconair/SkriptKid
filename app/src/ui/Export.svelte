<script lang="ts">
  import { onMount } from 'svelte'
  import { breakdownCsv } from '../core/breakdown'
  import { exportFdx, exportFountain, toProjectFile } from '../core/project'
  import { safeName, saveFile } from '../platform/files'
  import type { Session } from '../state/session.svelte'
  import Icon from './Icon.svelte'

  let { session, onclose }: { session: Session; onclose: () => void } = $props()
  let dialog: HTMLDialogElement
  let busy = $state('')
  let note = $state('')
  let error = $state('')
  onMount(() => { dialog.showModal() })

  const name = () => safeName(session.title)
  const boards = $derived(session.info.scenes.some((s) => session.shots[s.id]?.length))
  const items = [
    { id: 'pdf', label: 'Drehbuch als PDF', detail: 'Mit Titelblatt, exakt wie in der Ansicht' },
    { id: 'board', label: 'Storyboard als PDF', detail: 'A4 quer, sechs Bilder pro Seite' },
    { id: 'fdx', label: 'Final Draft', detail: '.fdx für Final Draft, Fade In, Arc Studio' },
    { id: 'fountain', label: 'Fountain', detail: 'Reiner Text, von fast jeder Drehbuch-App lesbar' },
    { id: 'csv', label: 'Auszüge als Tabelle', detail: 'Szenen, Orte, Personen, Requisiten für Excel und Numbers' },
    { id: 'json', label: 'Sicherung', detail: 'Alles in einer Datei, auch Storyboard und Besetzung' },
  ]
  async function run(id: string) {
    busy = id; note = ''; error = ''
    const p = session.project()
    try {
      let done: string | null = null
      if (id === 'pdf' || id === 'board') {
        const { boardPdf, browserFonts, scriptPdf } = await import('../platform/pdf')
        const fonts = await browserFonts()
        const bytes = id === 'pdf' ? await scriptPdf(p, fonts) : await boardPdf(p, session.looks, session.info.scenes, fonts, (a, b) => { note = `Bild ${a} von ${b}` })
        note = ''
        done = await saveFile(id === 'pdf' ? `${name()}.pdf` : `${name()} Storyboard.pdf`, bytes, 'application/pdf')
      } else if (id === 'fdx') done = await saveFile(`${name()}.fdx`, exportFdx(p), 'application/xml')
      else if (id === 'fountain') done = await saveFile(`${name()}.fountain`, exportFountain(p), 'text/plain')
      else if (id === 'csv') done = await saveFile(`${name()} Auszüge.csv`, breakdownCsv(session.info), 'text/csv')
      else done = await saveFile(`${name()} SkriptKid.json`, toProjectFile(p), 'application/json')
      note = done ?? ''
    } catch (e) { note = ''; error = (e as Error).message } finally { busy = '' }
  }
</script>

<dialog class="dialog" bind:this={dialog} {onclose} aria-labelledby="ex-t">
  <header><h2 id="ex-t">Exportieren</h2><button class="icon" aria-label="Schließen" onclick={() => dialog.close()}><Icon name="close" /></button></header>
  <ul>
    {#each items as i (i.id)}
      <li><button disabled={!!busy || (i.id === 'board' && !boards)} onclick={() => run(i.id)}><b>{i.label}</b><span class="quiet">{busy === i.id ? 'Wird erstellt …' : i.id === 'board' && !boards ? 'Noch keine Bilder im Storyboard' : i.detail}</span></button></li>
    {/each}
  </ul>
  {#if note}<p role="status">{note}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</dialog>

<style>
  li { border-top: 1px solid var(--rule); }
  li button { display: grid; width: 100%; padding: 12px 4px; }
  li button:hover:not(:disabled) { background: var(--raised); }
  li b { font-size: 17px; }
  p { margin-top: 14px; }
</style>
