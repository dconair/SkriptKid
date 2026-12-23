<script lang="ts">
  import type { SceneInfo } from '../core/breakdown'
  import { formatEighths } from '../core/layout'
  import type { Session } from '../state/session.svelte'
  import Icon from './Icon.svelte'
  import { reveal } from './motion'

  let { session, onpick, onnew }: { session: Session; onpick: (s: SceneInfo) => void; onnew: () => void } = $props()

  let drag = $state<{ from: number; to: number; y: number } | null>(null)
  let listEl: HTMLOListElement
  const scenes = $derived(session.info.scenes)

  const where = (s: SceneInfo) => {
    const p = { INT: 'Innen', EXT: 'Außen', 'INT/EXT': 'Innen und außen', '': '' }[s.heading.place]
    const t = s.heading.time ? s.heading.time[0]!.toUpperCase() + s.heading.time.slice(1).toLowerCase() : ''
    return [p, t].filter(Boolean).join(', ')
  }

  function start(e: PointerEvent, from: number) {
    e.preventDefault()
    const grip = e.currentTarget as HTMLElement
    grip.setPointerCapture(e.pointerId)
    const y0 = e.clientY
    drag = { from, to: from, y: 0 }
    const move = (ev: PointerEvent) => {
      const rows = [...listEl.children] as HTMLElement[]
      let to = rows.length
      for (const [i, r] of rows.entries()) { const b = r.getBoundingClientRect(); if (ev.clientY < b.top + b.height / 2) { to = i; break } }
      drag = { from, to, y: ev.clientY - y0 }
    }
    const end = (ok: boolean) => () => {
      grip.removeEventListener('pointermove', move)
      grip.onpointerup = grip.onpointercancel = null
      const d = drag
      drag = null
      if (ok && d) session.moveScene(d.from, d.to)
    }
    grip.addEventListener('pointermove', move)
    grip.onpointerup = end(true)
    grip.onpointercancel = end(false)
  }
  function keys(e: KeyboardEvent, i: number) {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    e.preventDefault()
    const to = e.key === 'ArrowUp' ? i - 1 : i + 2
    if (to < 0 || to > scenes.length) return
    session.moveScene(i, to)
    const next = e.key === 'ArrowUp' ? i - 1 : i + 1
    requestAnimationFrame(() => (listEl.children[next]?.querySelector('.strip') as HTMLElement | null)?.focus())
  }
</script>

<nav class="strips" aria-label="Szenen">
  <ol bind:this={listEl} {@attach reveal({ children: 'li' })}>
    {#each scenes as s, i (s.id)}
      <li class={[s.tone, { active: i === session.sceneIndex, dragging: drag?.from === i, before: drag && drag.to === i && drag.from !== i && drag.from !== i - 1, after: drag && i === scenes.length - 1 && drag.to === scenes.length && drag.from !== i }]}
        style:min-height="{Math.min(132, 50 + s.eighths * 4)}px" style:transform={drag?.from === i ? `translateY(${drag.y}px)` : undefined}>
        <button class="strip" aria-current={i === session.sceneIndex ? 'true' : undefined} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" onclick={() => onpick(s)} onkeydown={(e) => keys(e, i)}>
          <span class="no">{s.number}</span>
          <span class="place"><b>{s.heading.location || 'Ohne Ort'}</b>{#if s.heading.sub}<b class="sub">{s.heading.sub}</b>{/if}<span>{where(s)}</span></span>
          <span class="len" aria-label="{formatEighths(s.eighths)} Seiten"><span class="eighths">{formatEighths(s.eighths)}</span></span>
        </button>
        <button class="grip" tabindex="-1" aria-hidden="true" title="Ziehen zum Umsortieren" onpointerdown={(e) => start(e, i)}><Icon name="grip" size={18} /></button>
      </li>
    {/each}
  </ol>
  {#if !scenes.length}<p class="none quiet">Noch keine Szene. Schreib „Innen.“ oder „Außen.“, und hier entsteht der erste Streifen.</p>{/if}
  <button class="btn bare new" onclick={onnew}><Icon name="plus" size={18} />Neue Szene</button>
</nav>

<style>
  .strips { height: 100%; overflow-y: auto; background: var(--panel); padding: 8px 8px 24px; }
  ol { display: grid; gap: 3px; }
  li { position: relative; display: flex; color: var(--card-ink); background: var(--innen-tag); }
  li.aussen-tag { background: var(--aussen-tag); }
  li.innen-nacht { background: var(--innen-nacht); }
  li.aussen-nacht { background: var(--aussen-nacht); }
  li.active { box-shadow: inset 6px 0 0 #bd2a17; }
  li.dragging { z-index: 2; opacity: .92; }
  li.before::before, li.after::after { content: ''; position: absolute; left: 0; right: 0; height: 3px; background: var(--red); z-index: 3; }
  li.before::before { top: -3px; }
  li.after::after { bottom: -3px; }
  .strip { display: grid; grid-template-columns: 30px minmax(0, 1fr) auto; gap: 4px; align-items: start; flex: 1; min-width: 0; padding: 8px 4px 8px 14px; }
  .strip:focus-visible { outline-color: #111; outline-offset: -4px; }
  .no { font-weight: 700; font-size: 19px; line-height: 1; padding-top: 1px; }
  .place { display: grid; font-size: 13px; line-height: 1.25; }
  .place b { font-size: 14px; overflow: hidden; text-overflow: ellipsis; text-transform: uppercase; }
  .place .sub { font-weight: 500; }
  .len { font-size: 18px; line-height: 1.2; font-weight: 500; }
  .grip { flex: none; width: 26px; display: grid; place-items: center; opacity: .35; cursor: grab; touch-action: none; }
  li:hover .grip, .grip:active { opacity: .85; }
  .none { padding: 10px 6px; }
  .new { width: 100%; justify-content: flex-start; margin-top: 8px; }
  @media (pointer: coarse) { .grip { width: 40px; opacity: .6; } }
</style>
