<script lang="ts">
  import { onMount } from 'svelte'
  import type { AiRequest, AiRewrite, AiScene } from '../../../shared/ai'
  import { toElements, toSceneDraft, type SceneDraft } from '../core/draft'
  import { shotSvg } from '../core/sketch'
  import { textOf, type ScriptElement } from '../core/types'
  import { AiError, type AiProvider } from '../platform/ai'
  import { findDictation, type Dictation } from '../platform/dictation'
  import type { Session } from '../state/session.svelte'
  import Icon from './Icon.svelte'
  import { reveal } from './motion'

  let { session, ai, ondone, onsettings }: { session: Session; ai: AiProvider | null | undefined; ondone: () => void; onsettings: () => void } = $props()

  let mode = $state<'neu' | 'stelle'>('neu')
  let text = $state('')
  let guess = $state('')
  let wish = $state('')
  let busy = $state<AbortController | null>(null)
  let seconds = $state(0)
  let error = $state('')
  let result = $state.raw<{ ai: AiScene; draft: SceneDraft } | null>(null)
  let variants = $state.raw<{ from: number; to: number; ids: string; list: AiRewrite['variants'] } | null>(null)
  let mic = $state<Dictation | null>(null)
  let listening = $state(false)

  /** Ausgewählte Absätze, sonst der Absatz an der Schreibmarke */
  const range = $derived.by(() => {
    void session.tick
    const { $from: a, $to: b } = session.editor.selection
    let from = a.index(0), to = Math.min(b.index(0) + 1, session.elements.length)
    // Höchstens bis zur nächsten Überschrift: Eine Szene samt Bildern darf dabei nie verschwinden.
    if (session.elements[from]?.type === 'scene') from++
    const border = session.elements.findIndex((e, i) => i > from && e.type === 'scene')
    if (border > 0) to = Math.min(to, border)
    // Dialog nie ohne seinen Namen überarbeiten
    while (from > 0 && ['dialogue', 'parenthetical'].includes(session.elements[from]?.type ?? '')) from--
    while (['dialogue', 'parenthetical'].includes(session.elements[to]?.type ?? '')) to++
    return { from, to }
  })
  const passage = $derived(session.elements.slice(range.from, range.to).filter((e) => e.type !== 'scene' && textOf(e).trim()))
  const known = $derived(new Set(session.info.cast.map((c) => c.name)))

  onMount(() => {
    let off = () => {}
    void findDictation().then((d) => {
      mic = d
      off = d?.listen({
        text: (t) => { text = text ? text + t : t.trimStart() }, partial: (t) => { guess = t },
        active: (on) => { listening = on }, error: (m) => { error = m },
      }) ?? off
    })
    return () => { off(); mic?.stop(); busy?.abort() }
  })

  function context(): Pick<AiRequest, 'lang' | 'title' | 'characters' | 'locations'> {
    return { lang: session.lang, title: session.title, characters: session.info.cast.map((c) => c.name), locations: session.info.locations.map((l) => l.name) }
  }
  async function call<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
    error = ''; seconds = 0
    const ctl = new AbortController()
    busy = ctl
    const timer = setInterval(() => seconds++, 1000)
    try { return await fn(ctl.signal) } catch (e) {
      if (!(e instanceof AiError && e.cancelled)) error = (e as Error).message
      return null
    } finally { clearInterval(timer); busy = null }
  }

  async function write() {
    if (!ai || !text.trim()) return
    mic?.stop()
    result = null
    const cur = session.scene
    const before = cur ? `${cur.title}. ${session.scenes[cur.id]?.synopsis ?? session.elements.slice(cur.from + 1, cur.to).map(textOf).join(' ').slice(0, 700)}` : undefined
    const r = await call((s) => ai!.run('scene', { ...context(), instruction: text, before }, s))
    if (r) result = { ai: r, draft: toSceneDraft(r, session.lang) }
  }
  function apply() {
    if (!result) return
    session.insertScene(result.draft.elements, result.draft.meta, result.draft.shots)
    result = null; text = ''
    ondone()
  }

  const mark = (els: ScriptElement[]) => JSON.stringify(els.map((e) => [e.id, e.type, textOf(e)]))
  async function rewrite(w: string) {
    if (!ai || !passage.length) return
    variants = null
    const from = session.elements.indexOf(passage[0]!), to = session.elements.indexOf(passage[passage.length - 1]!) + 1
    const ids = mark(passage)
    const r = await call((s) => ai!.run('rewrite', { ...context(), instruction: w, heading: session.scene?.title, elements: passage.map((e) => ({ type: e.type, text: textOf(e) })) }, s))
    if (r) variants = { from, to, ids, list: r.variants }
  }
  function take(i: number) {
    if (!variants) return
    const now = session.elements.slice(variants.from, variants.to).filter((e) => textOf(e).trim())
    if (mark(now) !== variants.ids) { error = 'Die Stelle wurde inzwischen geändert. Markiere sie neu.'; variants = null; return }
    const fresh = toElements(variants.list[i]!.elements)
    // Bilder folgen der überarbeiteten Stelle, soweit die Absätze einander entsprechen.
    session.elements.slice(variants.from, variants.to).forEach((old, k) => { if (fresh[k]?.type === old.type) fresh[k] = { ...fresh[k]!, id: old.id } })
    session.replace(variants.from, variants.to, fresh)
    variants = null; wish = ''
    ondone()
  }
</script>

{#snippet script(els: Pick<ScriptElement, 'type' | 'runs'>[])}
  <div class="mini">{#each els as e, i (i)}<p class={e.type}>{textOf(e)}</p>{/each}</div>
{/snippet}

<div class="assistant">
  <div class="modes" role="group" aria-label="Aufgabe">
    <button aria-pressed={mode === 'neu'} onclick={() => { mode = 'neu'; error = '' }}>Neue Szene</button>
    <button aria-pressed={mode === 'stelle'} onclick={() => { mode = 'stelle'; error = '' }}>Stelle überarbeiten</button>
  </div>

  {#if ai === null}
    <div class="setup">
      <h2>Claude ist noch nicht verbunden</h2>
      <p>Trag die Adresse eures Servers ein. Er hält den API-Schlüssel, die App bekommt ihn nie zu sehen. Alles andere in SkriptKid läuft auch ohne.</p>
      <button class="btn main" onclick={onsettings}>Verbindung einrichten</button>
    </div>
  {:else if mode === 'neu'}
    {#if !result}
      <label for="desc"><h2>Was passiert in der Szene?</h2></label>
      <div class="field">
        <textarea id="desc" rows="7" bind:value={text} disabled={!!busy} placeholder="Zwei Geschwister räumen nachts die Werkstatt ihres Vaters aus. Unter einer Plane steht ein Motorrad, von dem keiner wusste."></textarea>
        {#if guess}<p class="quiet guess">{guess}</p>{/if}
      </div>
      <div class="row">
        {#if busy}
          <button class="btn" onclick={() => busy?.abort()}><Icon name="stop" size={18} />Abbrechen</button>
          <p class="quiet" role="status">Claude schreibt, {seconds} s</p>
        {:else}
          <button class="btn main" disabled={!text.trim() || !ai} onclick={write}>Szene schreiben</button>
          {#if mic}<button class="icon" aria-pressed={listening} aria-label={listening ? 'Diktat beenden' : 'Diktieren'} onclick={() => (listening ? mic!.stop() : mic!.start(session.lang))}><Icon name="mic" /></button>{/if}
        {/if}
      </div>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <p class="quiet">Du bekommst Ort, Personen, Requisiten, Text und erste Bilder als Vorschlag. Übernommen wird erst, wenn du es sagst.</p>
    {:else}
      {const r = $derived(result)}
      <div class="result" {@attach reveal({ children: '.line' })}>
        <h2 class="line">{textOf(r.draft.elements[0]!)}</h2>
        <p class="line">{r.ai.synopsis}</p>
        <section class="line">
          <h3>Personen</h3>
          <ul>{#each r.ai.characters as c (c.name)}<li><b>{c.name}{#if !known.has(c.name)}<em>neu</em>{/if}</b><span class="quiet">{[c.description, c.speaks ? '' : 'ohne Dialog'].filter(Boolean).join(', ')}</span></li>{/each}</ul>
        </section>
        {#if r.ai.extras.length}<section class="line"><h3>Komparsen</h3><p>{r.ai.extras.join(', ')}</p></section>{/if}
        {#if r.ai.props.length}<section class="line"><h3>Requisiten</h3><p>{r.ai.props.join(', ')}</p></section>{/if}
        <section class="line"><h3>Text</h3>{@render script(r.draft.elements.slice(1))}</section>
        {#if r.draft.shots.length}<section class="line"><h3>Bilder</h3><div class="shots">{#each r.draft.shots as s (s.id)}<div>{@html shotSvg(s, session.looks)}</div>{/each}</div></section>{/if}
      </div>
      <div class="row sticky">
        <button class="btn main" onclick={apply}>Ins Skript übernehmen</button>
        <button class="btn" onclick={() => (result = null)}>Zurück</button>
        <button class="btn" onclick={write}>Neu schreiben</button>
      </div>
    {/if}
  {:else if variants}
    <h2>Welche Fassung?</h2>
    <div class="variants" {@attach reveal({ children: '.variant' })}>
      {#each variants.list as v, i (i)}
        <div class="variant">
          <h3>{'ABC'[i]}: {v.note}</h3>
          {@render script(toElements(v.elements))}
          <button class="btn main" onclick={() => take(i)}>{'ABC'[i]} übernehmen</button>
        </div>
      {/each}
    </div>
    <button class="btn" onclick={() => (variants = null)}>Original behalten</button>
  {:else}
    <h2>Was soll anders werden?</h2>
    {#if passage.length}{@render script(passage)}{:else}<p>Setz die Schreibmarke in eine Zeile oder markiere mehrere.</p>{/if}
    <div class="wishes">
      {#each ['Kürzer', 'Mehr Subtext', 'Natürlicher gesprochen', 'Mehr Spannung'] as w (w)}
        <button class="btn" disabled={!!busy || !passage.length || !ai} onclick={() => rewrite(w)}>{w}</button>
      {/each}
    </div>
    <form onsubmit={(e) => { e.preventDefault(); void rewrite(wish) }}>
      <label class="label" for="wish">Eigener Wunsch</label>
      <input id="wish" bind:value={wish} disabled={!!busy} placeholder="Oskar soll weniger preisgeben" />
      <div class="row">
        {#if busy}<button type="button" class="btn" onclick={() => busy?.abort()}><Icon name="stop" size={18} />Abbrechen</button><p class="quiet" role="status">Claude schreibt, {seconds} s</p>
        {:else}<button class="btn main" disabled={!wish.trim() || !passage.length || !ai}>Zwei Fassungen holen</button>{/if}
      </div>
    </form>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
  {/if}
</div>

<style>
  .assistant { display: grid; gap: 16px; padding: 0 18px 32px; align-content: start; }
  .modes { display: flex; gap: 18px; margin-top: 10px; }
  .modes button { min-height: 40px; font-weight: 500; color: var(--muted); }
  .modes button[aria-pressed='true'] { color: var(--ink); font-weight: 700; box-shadow: inset 0 -3px 0 var(--red); }
  h2 { font-size: 22px; }
  h3 { font-size: 15px; margin-bottom: 5px; }
  .setup { display: grid; gap: 14px; justify-items: start; }
  .field { display: grid; gap: 6px; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  form .row { margin-top: 12px; }
  .sticky { position: sticky; bottom: 0; background: var(--panel); padding: 12px 0; margin-bottom: -20px; }
  .result { display: grid; gap: 16px; }
  li { display: grid; padding: 6px 0; border-bottom: 1px solid var(--rule); }
  li em { font-style: normal; font-weight: 500; font-size: 13px; color: var(--red); margin-left: 8px; }
  .shots { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
  .wishes { display: flex; flex-wrap: wrap; gap: 6px; }
  .variants { display: grid; gap: 20px; }
  .variant { display: grid; gap: 8px; justify-items: start; }
  .mini { width: 100%; background: var(--paper); padding: 14px; font: 13px/1.3 'Courier Prime', monospace; font-feature-settings: normal; white-space: pre-wrap; max-height: 340px; overflow: auto; }
  .mini p { margin-top: .9em; }
  .mini p:first-child { margin-top: 0; }
  .mini .character { padding-left: 11ch; text-transform: uppercase; }
  .mini .parenthetical { padding-left: 7ch; margin-top: 0; }
  .mini .dialogue { padding: 0 3ch 0 4ch; margin-top: 0; }
  .mini .transition { text-align: right; }
</style>
