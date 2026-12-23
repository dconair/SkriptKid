<script lang="ts">
  import { onMount } from 'svelte'
  import { newProject, toProjectFile } from '../core/project'
  import { sampleProject } from '../core/sample'
  import { el, type Project } from '../core/types'
  import { findAi, type AiProvider } from '../platform/ai'
  import { findSpeech, type SpeechProvider } from '../platform/speech'
  import { safeName, saveFile } from '../platform/files'
  import { isPreview } from '../platform/host'
  import { getSetting, listProjects, saveProject, setSetting } from '../state/db'
  import { Session } from '../state/session.svelte'
  import { insertElements } from '../editor/commands'
  import Animatic from './Animatic.svelte'
  import Assistant from './Assistant.svelte'
  import Export from './Export.svelte'
  import Icon, { type IconName } from './Icon.svelte'
  import Library from './Library.svelte'
  import Lists from './Lists.svelte'
  import { reveal } from './motion'
  import SceneNeeds from './SceneNeeds.svelte'
  import Script from './Script.svelte'
  import Settings from './Settings.svelte'
  import Storyboard from './Storyboard.svelte'
  import Strips from './Strips.svelte'

  type View = 'szenen' | 'skript' | 'storyboard' | 'auszuege'
  let session = $state.raw<Session | null>(null)
  let ready = $state(false)
  let view = $state<View>('skript')
  let side = $state<'bedarf' | 'claude'>('bedarf')
  let sheet = $state(false)
  let dialog = $state<'export' | 'settings' | null>(null)
  let playing = $state<string[] | null>(null)
  let ai = $state.raw<AiProvider | null | undefined>(undefined)
  let speech = $state.raw<SpeechProvider | null>(null)
  let width = $state(typeof innerWidth === 'number' ? innerWidth : 1280)
  let keyboard = $state(false)
  const compact = $derived(width < 760)
  const narrow = $derived(width < 1240)

  const TABS: { id: View; label: string; icon: IconName }[] = [
    { id: 'szenen', label: 'Szenen', icon: 'strips' }, { id: 'skript', label: 'Skript', icon: 'page' },
    { id: 'storyboard', label: 'Storyboard', icon: 'board' }, { id: 'auszuege', label: 'Auszüge', icon: 'list' },
  ]
  const tabs = $derived(compact ? TABS : TABS.slice(1))

  const loadAi = () => { void findAi().then((x) => { ai = x }) }
  function open(p: Project) {
    session?.destroy()
    session = new Session(p)
    view = 'skript'
    void setSetting('last', p.id)
  }
  let rescued = $state('')
  async function rescue() {
    if (!session) return
    try { rescued = (await saveFile(`${safeName(session.title)} SkriptKid.json`, toProjectFile(session.project()), 'application/json')) ?? '' } catch (e) { rescued = (e as Error).message }
  }
  function leave() { session?.destroy(); session = null; void setSetting('last', '') }

  onMount(() => {
    loadAi()
    void findSpeech().then((s) => { speech = s })
    void (async () => {
      try {
        const [list, last] = [await listProjects(), await getSetting<string>('last')]
        const p = list.find((x) => x.id === last)
        if (p) { try { open(p) } catch { session = null; void setSetting('last', '') } }
        else if (!list.length && last === undefined) { const s = sampleProject(); await saveProject(s); open(s) }
      } catch { open(newProject()) }
      ready = true
    })()
    const flush = () => { if (document.visibilityState === 'hidden') void session?.save() }
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('pagehide', flush)
    // iOS lässt die Tastatur über die Seite gleiten; die App rückt auf den sichtbaren Bereich.
    const vv = window.visualViewport
    const fit = () => {
      if (!vv) return
      keyboard = vv.height < screen.height * 0.62 && matchMedia('(pointer: coarse)').matches
      document.documentElement.style.setProperty('--vh', `${vv.height}px`)
      document.documentElement.style.setProperty('--vt', `${vv.offsetTop}px`)
    }
    vv?.addEventListener('resize', fit)
    vv?.addEventListener('scroll', fit)
    fit()
    return () => { document.removeEventListener('visibilitychange', flush); window.removeEventListener('pagehide', flush); vv?.removeEventListener('resize', fit); vv?.removeEventListener('scroll', fit) }
  })

  function newScene() {
    if (!session) return
    const head = el('scene', session.lang === 'de' ? 'INNEN. ' : 'INT. ')
    const at = session.scene ? session.scene.to : session.elements.length
    session.dispatch(insertElements(session.editor, [head], at))
    session.refresh()
    view = 'skript'
    const s = session
    setTimeout(() => s.goTo(s.elements.findIndex((e) => e.id === head.id)), 60)
  }
  function toScene(index: number) {
    if (!session) return
    const s = session.info.scenes[index]
    if (!s) return
    if (view !== 'storyboard') view = 'skript'
    const from = s.from
    setTimeout(() => {
      session?.goTo(from, !compact)
      if (view === 'storyboard') document.querySelector(`[data-scene="${s.id}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    }, 40)
  }
  let opener: Element | null = null
  function sheetFocus(node: HTMLElement) {
    if (!narrow) return
    opener = document.activeElement
    node.focus({ preventScroll: true })
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }) }
  }
  function describe() { side = 'claude'; if (narrow) sheet = true }
</script>

<svelte:window bind:innerWidth={width} />

<svelte:boundary onerror={(e) => console.error(e)}>
{#if session}
  {const s = $derived(session)}
  <div class={["app", { compact, narrow }]}>
    <header class="top">
      <button class="title" onclick={leave} aria-label="Zurück zu allen Skripten. Geöffnet: {s.title}"><Icon name="left" size={20} /><b>{s.title}</b>{#if s.sample}<span class="quiet">Beispiel</span>{/if}</button>
      {#if !compact}
        <nav aria-label="Ansicht">{#each tabs as t (t.id)}<button aria-current={view === t.id ? 'page' : undefined} onclick={() => (view = t.id)}>{t.label}</button>{/each}</nav>
      {/if}
      <div class="tools">
        {#if s.saved === 'fehler'}<span class="error" role="alert">Nicht gespeichert</span>{/if}
        {#if view === 'skript'}
          <button class="icon" aria-label="Rückgängig" disabled={!s.canUndo} onclick={() => s.undo()}><Icon name="undo" /></button>
          <button class="icon" aria-label="Wiederholen" disabled={!s.canRedo} onclick={() => s.redo()}><Icon name="redo" /></button>
        {/if}
        <button class="icon" aria-label="Skript und Verbindung einstellen" onclick={() => (dialog = 'settings')}><Icon name="settings" /></button>
        {#if isPreview && !compact}<claude-share></claude-share>{/if}
        <button class="btn" onclick={() => (dialog = 'export')}>{compact ? 'Export' : 'Exportieren'}</button>
        {#if narrow && !compact && view === 'skript'}<button class="btn main" onclick={() => (sheet = !sheet)} aria-expanded={sheet}>Szene</button>{/if}
      </div>
    </header>

    {#if !compact}<aside class="left"><Strips session={s} onpick={(x) => toScene(s.info.scenes.indexOf(x))} onnew={newScene} /></aside>{/if}

    <main>
      {#key view}
        <div class="view" {@attach reveal()}>
          {#if view === 'skript'}<Script session={s} {compact} onassist={describe} />
          {:else if view === 'storyboard'}<Storyboard session={s} ai={ai ?? null} onplay={(ids) => (playing = ids)} />
          {:else if view === 'auszuege'}<Lists session={s} onpick={toScene} />
          {:else}<Strips session={s} onpick={(x) => toScene(s.info.scenes.indexOf(x))} onnew={newScene} />{/if}
        </div>
      {/key}
    </main>

    {#if view === 'skript' && (!narrow || sheet)}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <aside class={["right", { sheet: narrow }]} tabindex="-1" aria-label="Szene und Claude" {@attach sheetFocus}
        onkeydown={(e) => { if (narrow && e.key === 'Escape') { e.preventDefault(); sheet = false } }}>
        <div class="switch">
          <button aria-pressed={side === 'bedarf'} onclick={() => (side = 'bedarf')}>Szene</button>
          <button aria-pressed={side === 'claude'} onclick={() => (side = 'claude')}>Mit Claude schreiben</button>
          {#if narrow}<button class="icon" aria-label="Schließen" onclick={() => (sheet = false)}><Icon name="close" /></button>{/if}
        </div>
        <div class="body">
          {#if side === 'bedarf'}<SceneNeeds session={s} ai={ai ?? null} onboard={() => { sheet = false; view = 'storyboard' }} />
          {:else}<Assistant session={s} {ai} ondone={() => { if (narrow) sheet = false; else side = 'bedarf' }} onsettings={() => (dialog = 'settings')} />{/if}
        </div>
      </aside>
    {/if}

    <!-- Mit offener Tastatur zählt jede Zeile: Die Navigation macht Platz. -->
    {#if compact && !keyboard}
      <nav class="bottom" aria-label="Ansicht">{#each tabs as t (t.id)}<button aria-current={view === t.id ? 'page' : undefined} onclick={() => { view = t.id; sheet = false }}><Icon name={t.icon} /><span>{t.label}</span></button>{/each}</nav>
    {/if}
  </div>

  {#if dialog === 'export'}<Export session={s} onclose={() => (dialog = null)} />{/if}
  {#if dialog === 'settings'}<Settings session={s} aiLabel={ai ? ai.label : 'Noch nicht verbunden'} onclose={() => (dialog = null)} onai={loadAi} />{/if}
  {#if playing}<Animatic session={s} scenes={playing} {speech} onclose={() => (playing = null)} />{/if}
{:else if ready}
  <Library onopen={open} />
{/if}
  {#snippet failed(_error, reset)}
    <!-- Ein beschädigtes Skript darf nie den Weg zu den anderen versperren. -->
    <main class="broken">
      <h1>Dieses Skript lässt sich nicht anzeigen</h1>
      <p>Der Text ist noch da. Sichere ihn als Datei und geh dann zurück zu deinen anderen Skripten.</p>
      <div><button class="btn" onclick={rescue}>Als Datei sichern</button><button class="btn main" onclick={() => { const s = session; session = null; ready = true; void setSetting('last', ''); s?.destroy(); reset() }}>Zu allen Skripten</button></div>
      {#if rescued}<p role="status">{rescued}</p>{/if}
    </main>
  {/snippet}
</svelte:boundary>

<style>
  .app { position: fixed; left: 0; right: 0; top: var(--vt, 0px); height: var(--vh, 100dvh); display: grid; grid-template: 'top top top' auto 'left main right' minmax(0, 1fr) / 264px minmax(0, 1fr) auto; }
  .top { grid-area: top; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: stretch; gap: 20px; background: var(--panel); padding: env(safe-area-inset-top) 10px 0 6px; min-height: 52px; z-index: 3; }
  .title { display: flex; align-items: center; gap: 6px; min-width: 0; padding: 0 8px; }
  .title b { font-size: 17px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .title .quiet { margin-left: 4px; }
  .title:hover b { text-decoration: underline; text-underline-offset: 4px; }
  /* Registerblätter: Die aktive Ansicht geht ohne Kante in die Arbeitsfläche über. */
  .top nav { display: flex; align-items: flex-end; }
  .top nav button { min-height: 42px; padding: 0 18px; font-weight: 500; color: var(--muted); border-radius: 3px 3px 0 0; }
  .top nav button:hover { color: var(--ink); }
  .top nav button[aria-current] { background: var(--desk); color: var(--ink); font-weight: 700; }
  .tools { display: flex; align-items: center; justify-content: flex-end; gap: 4px; }
  claude-share { --claude-color: var(--ink); --claude-background: var(--raised); --claude-radius: 3px; --claude-height: 40px; --claude-font-family: 'Ronzino', sans-serif; }
  .left { grid-area: left; min-height: 0; }
  main { grid-area: main; min-width: 0; min-height: 0; position: relative; }
  .view { height: 100%; position: relative; }
  .broken { display: grid; gap: 18px; justify-items: start; max-width: 620px; padding: max(60px, 12vh) 24px; }
  .broken div { display: flex; flex-wrap: wrap; gap: 8px; }
  .right { grid-area: right; width: 340px; min-height: 0; display: flex; flex-direction: column; background: var(--panel); }
  .right:focus-visible { outline: none; }
  .switch { display: flex; align-items: center; gap: 2px; padding: 6px 12px 0; }
  .switch button:not(.icon) { min-height: 40px; padding: 0 8px; font-weight: 500; color: var(--muted); }
  .switch button[aria-pressed='true'] { color: var(--ink); font-weight: 700; }
  .switch .icon { margin-left: auto; }
  .body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
  .right.sheet { grid-area: main; justify-self: end; width: min(400px, 100%); z-index: 4; }
  .app.narrow { grid-template-columns: 232px minmax(0, 1fr); grid-template-areas: 'top top' 'left main'; }
  @media (max-width: 960px) { .app.narrow { grid-template-columns: 200px minmax(0, 1fr); } }
  .app.compact { grid-template: 'top' auto 'main' minmax(0, 1fr) 'bottom' auto / minmax(0, 1fr); }
  .compact .right.sheet { width: 100%; }
  /* Auf Tablets schrumpft der Titel, Reiter und Werkzeuge überdecken sich nie. */
  .narrow .top { grid-template-columns: minmax(0, 1fr) auto auto; gap: 8px; }
  .narrow .top nav button { padding: 0 12px; }
  .compact .top { gap: 4px; grid-template-columns: minmax(0, 1fr) auto; padding-right: 8px; }
  .compact .title .quiet { display: none; }
  .bottom { grid-area: bottom; display: grid; grid-template-columns: repeat(4, 1fr); background: var(--panel); padding-bottom: env(safe-area-inset-bottom); border-top: 1px solid var(--rule); }
  .bottom button { display: grid; justify-items: center; gap: 2px; padding: 7px 0 6px; font-size: 13px; font-weight: 500; color: var(--muted); }
  .bottom button[aria-current] { color: var(--ink); font-weight: 700; background: var(--raised); }
</style>
