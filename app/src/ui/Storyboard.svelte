<script lang="ts">
  import { onMount } from 'svelte'
  import type { SceneInfo } from '../core/breakdown'
  import { toShots } from '../core/draft'
  import { MOVES, SIZES, autoShots, coverage } from '../core/shots'
  import { shotSvg } from '../core/sketch'
  import { clock, timeline } from '../core/timing'
  import { textOf, uid, type Shot } from '../core/types'
  import { AiError, type AiProvider } from '../platform/ai'
  import type { Session } from '../state/session.svelte'
  import Icon from './Icon.svelte'
  import { reveal } from './motion'
  import ShotEditor from './ShotEditor.svelte'

  let { session, ai, onplay }: { session: Session; ai: AiProvider | null; onplay: (sceneIds: string[]) => void } = $props()

  let open = $state<{ scene: string; index: number } | null>(null)
  let busy = $state<{ scene: string; ctl: AbortController } | null>(null)
  let error = $state<{ scene: string; text: string } | null>(null)
  let undo = $state<{ scene: string; shots: Shot[]; text: string } | null>(null)
  let root: HTMLDivElement

  const project = $derived.by(() => { void session.info; return session.project() })
  const times = $derived(new Map(session.info.scenes.map((s) => [s.id, timeline(project, [s.id])])))
  const total = $derived([...times.values()].reduce((n, t) => n + t.seconds, 0))
  const drawn = $derived(session.info.scenes.filter((s) => session.shots[s.id]?.length).map((s) => s.id))
  const size = (s: Shot) => SIZES.find((x) => x.id === s.size)!
  const move = (s: Shot) => MOVES.find((x) => x.id === s.move)!
  const letter = (i: number) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26))

  onMount(() => {
    // Beim Öffnen zur Szene springen, an der gerade geschrieben wird
    if (session.sceneIndex > 0) root.querySelector(`[data-scene="${session.scene!.id}"]`)?.scrollIntoView({ block: 'start' })
  })

  function put(scene: string, shots: Shot[], text: string) {
    const old = $state.snapshot(session.shots[scene] ?? []) as Shot[]
    session.shots[scene] = shots
    undo = old.length ? { scene, shots: old, text } : null
    session.touch()
  }
  function derive(s: SceneInfo) { put(s.id, autoShots(session.elements, s), `Szene ${s.number} neu aufgelöst`) }

  async function ask(s: SceneInfo) {
    if (!ai) return
    const ctl = new AbortController()
    busy = { scene: s.id, ctl }; error = null
    const body = session.elements.slice(s.from + 1, s.to).filter((e) => e.type !== 'note' && textOf(e).trim())
    try {
      const r = await ai.run('shots', { lang: session.lang, instruction: '', title: session.title, heading: s.title, characters: s.speaking.concat(s.silent), elements: body.map((e) => ({ type: e.type, text: textOf(e) })) }, ctl.signal)
      put(s.id, toShots(r.shots, body.map((e) => e.id), { exterior: s.heading.place === 'EXT', night: s.tone.endsWith('nacht') }), `Szene ${s.number} neu aufgelöst`)
    } catch (e) { if (!(e instanceof AiError && e.cancelled)) error = { scene: s.id, text: (e as Error).message } } finally { busy = null }
  }

  function add(s: SceneInfo) {
    const shots = session.shots[s.id] ?? []
    const missing = coverage(session.elements, s, shots).uncovered
    const first = session.elements.find((e) => e.id === missing[0])
    const shot: Shot = {
      id: uid('s'), size: 'halbnah', angle: 'normal', move: 'fest', set: [], strokes: [], exterior: s.heading.place === 'EXT', night: s.tone.endsWith('nacht'),
      figures: s.speaking.slice(0, 1).map((name) => ({ name, x: 0.5, facing: 'kamera', pose: 'steht' })), caption: first ? textOf(first).slice(0, 110) : '', covers: missing.slice(0, 1),
    }
    session.shots[s.id] = [...shots, shot]
    session.touch()
    open = { scene: s.id, index: shots.length }
  }
  function remove(scene: string, index: number) {
    put(scene, (session.shots[scene] ?? []).filter((_, i) => i !== index), 'Bild gelöscht')
    open = null
  }
</script>

<div class="wrap" bind:this={root}>
  <header class="top">
    <h1>Storyboard</h1>
    <button class="btn main" disabled={!drawn.length} onclick={() => onplay(drawn)}><Icon name="play" size={18} />Animatic abspielen{#if drawn.length}, {clock(total)} Min.{/if}</button>
  </header>

  {#each session.info.scenes as s (s.id)}
    {const shots = $derived(session.shots[s.id] ?? [])}
    {const cov = $derived(coverage(session.elements, s, shots))}
    {const t = $derived(times.get(s.id))}
    <section data-scene={s.id}>
      <header class={s.tone}>
        <h2><span>{s.number}</span>{s.title.toUpperCase()}</h2>
        {#if shots.length}<button class="icon" aria-label="Szene {s.number} abspielen" onclick={() => onplay([s.id])}><Icon name="play" /></button>{/if}
      </header>
      {#if shots.length}
        <ol {@attach reveal({ children: 'li' })}>
          {#each shots as shot, i (shot.id)}
            <li>
              <button class="panel" onclick={() => (open = { scene: s.id, index: i })} aria-label="Bild {s.number}{letter(i)} bearbeiten: {shot.caption}">{@html shotSvg(shot, session.looks)}</button>
              <div class="meta"><b>{s.number}{letter(i)}</b><span>{size(shot).label}{shot.move === 'fest' ? '' : `, ${move(shot).label}`}</span><span class="sec">{Math.round(t?.shots[i]?.seconds ?? 0)} s</span></div>
              <p>{shot.caption}</p>
              {#if cov.orphaned.includes(shot.id)}<p class="error">Die Skriptstelle zu diesem Bild gibt es nicht mehr.</p>{/if}
            </li>
          {/each}
        </ol>
      {/if}
      <div class="tools">
        {#if busy?.scene === s.id}
          <button class="btn" onclick={() => busy?.ctl.abort()}><Icon name="stop" size={18} />Abbrechen</button><p class="quiet" role="status">Claude löst die Szene auf …</p>
        {:else}
          {#if !shots.length}<button class="btn main" onclick={() => derive(s)}>Bilder aus dem Skript ableiten</button>{/if}
          {#if ai}<button class="btn" disabled={!!busy} onclick={() => ask(s)}>{shots.length ? 'Mit Claude neu auflösen' : 'Mit Claude auflösen'}</button>{/if}
          <button class="btn" onclick={() => add(s)}><Icon name="plus" size={18} />Bild</button>
          {#if shots.length && cov.uncovered.length}<p class="quiet">{cov.uncovered.length} {cov.uncovered.length === 1 ? 'Skriptstelle' : 'Skriptstellen'} noch ohne Bild</p>{/if}
        {/if}
      </div>
      {#if error?.scene === s.id}<p class="error" role="alert">{error.text}</p>{/if}
    </section>
  {:else}
    <p>Schreib zuerst eine Szene. Danach lassen sich hier Bilder daraus ableiten.</p>
  {/each}
</div>

{#if undo}
  <div class="toast" role="status">{undo.text}<button onclick={() => { session.shots[undo!.scene] = undo!.shots; undo = null; session.touch() }}>Rückgängig</button><button class="icon" aria-label="Hinweis schließen" onclick={() => (undo = null)}><Icon name="close" size={18} /></button></div>
{/if}

{#if open && session.shots[open.scene]?.[open.index]}
  {const s = $derived(session.info.scenes.find((x) => x.id === open!.scene))}
  <ShotEditor {session} scene={open.scene} bind:index={open.index} label={(i) => `${s?.number ?? ''}${letter(i)}`} onclose={() => (open = null)} onremove={() => remove(open!.scene, open!.index)} />
{/if}

<style>
  .wrap { height: 100%; overflow-y: auto; padding: 26px 28px 90px; }
  .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px; margin-bottom: 24px; }
  h1 { font-size: 34px; }
  section { margin-bottom: 40px; scroll-margin-top: 12px; }
  section > header { display: flex; align-items: center; justify-content: space-between; min-height: 44px; padding: 0 6px 0 12px; margin-bottom: 14px; background: var(--innen-tag); color: var(--card-ink); }
  section > header .icon:hover { background: rgb(0 0 0 / .1); }
  header.aussen-tag { background: var(--aussen-tag); }
  header.innen-nacht { background: var(--innen-nacht); }
  header.aussen-nacht { background: var(--aussen-nacht); }
  h2 { font-size: 16px; display: flex; gap: 14px; padding: 8px 0; }
  ol { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 270px), 1fr)); gap: 24px 18px; }
  .panel { display: block; width: 100%; background: #fff; border-radius: 0; }
  .panel:hover { outline: 3px solid var(--ink); outline-offset: 0; }
  .panel :global(svg) { width: 100%; height: auto; }
  .meta { display: flex; gap: 10px; align-items: baseline; margin-top: 8px; }
  .meta .sec { margin-left: auto; color: var(--muted); }
  li p { font-size: 14px; color: var(--muted); text-wrap: pretty; }
  li p.error { color: var(--red); }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 16px; }
  .toast { position: absolute; left: 50%; bottom: 20px; translate: -50%; z-index: 6; display: flex; align-items: center; gap: 14px; background: var(--ink); color: light-dark(#fff, #111); padding: 4px 4px 4px 16px; border-radius: 3px; white-space: nowrap; }
  .toast button:not(.icon) { font-weight: 700; text-decoration: underline; text-underline-offset: 3px; min-height: 40px; }
  .toast .icon:hover { background: light-dark(#444, #ccc); }
  @media (max-width: 760px) { .wrap { padding: 18px 14px 80px; } h1 { font-size: 28px; } ol { grid-template-columns: repeat(auto-fill, minmax(min(100%, 230px), 1fr)); } }
</style>
