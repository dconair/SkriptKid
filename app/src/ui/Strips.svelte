<script lang="ts">
  import type { SceneInfo } from '../core/breakdown'
  import { formatEighths } from '../core/layout'
  import type { Session } from '../state/session.svelte'
  import Icon from './Icon.svelte'
  import { reveal } from './motion'

  let { session, onpick, onnew }: { session: Session; onpick: (s: SceneInfo) => void; onnew: () => void } = $props()

  let drag = $state<{ from: number; to: number; y: number } | null>(null)
  let menu = $state(-1)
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
    // Lagen einmal messen: Der gezogene Streifen wandert mit und würde sich sonst selbst treffen.
    const middles = ([...listEl.children] as HTMLElement[]).map((r) => { const b = r.getBoundingClientRect(); return b.top + b.height / 2 })
    let moved = false
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientY - y0) < 5) return
      moved = true
      const hit = middles.findIndex((m) => ev.clientY < m)
      const to = hit < 0 ? middles.length : hit
      drag = { from, to, y: ev.clientY - y0 }
    }
    const end = (ok: boolean) => () => {
      grip.removeEventListener('pointermove', move)
      grip.onpointerup = grip.onpointercancel = null
      const d = drag
      drag = null
      if (ok && d) session.moveScene(d.from, d.to)
      // Nur angetippt: Knöpfe zeigen, damit es auch ohne Ziehen geht.
      else if (ok && !moved) menu = menu === from ? -1 : from
    }
    grip.addEventListener('pointermove', move)
    grip.onpointerup = end(true)
    grip.onpointercancel = end(false)
  }
  function shift(i: number, to: number) { session.moveScene(i, to); if (menu >= 0) menu = to > i ? i + 1 : i - 1 }
  function keys(e: KeyboardEvent, i: number) {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    e.preventDefault()
    const to = e.key === 'ArrowUp' ? i - 1 : i + 2
    if (to < 0 || to > scenes.length) return
    shift(i, to)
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
        {#if menu === i}
          <span class="shift"><button aria-label="Szene {s.number} nach oben" disabled={i === 0} onclick={() => shift(i, i - 1)}><Icon name="up" size={18} /></button><button aria-label="Szene {s.number} nach unten" disabled={i === scenes.length - 1} onclick={() => shift(i, i + 2)}><Icon name="down" size={18} /></button></span>
        {/if}
        <button class="grip" aria-label="Szene {s.number} verschieben" aria-expanded={menu === i} title="Ziehen oder antippen" onpointerdown={(e) => start(e, i)} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); menu = menu === i ? -1 : i } }}><Icon name="grip" size={18} /></button>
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
  .place b { font-size: 14px; hyphens: auto; overflow-wrap: anywhere; text-transform: uppercase; }
  .place .sub { font-weight: 500; }
  .len { font-size: 18px; line-height: 1.2; font-weight: 500; }
  .grip { flex: none; width: 26px; display: grid; place-items: center; opacity: .35; cursor: grab; touch-action: none; }
  li:hover .grip, .grip:active { opacity: .85; }
  .grip:focus-visible, .shift button:focus-visible { outline-color: #111; outline-offset: -3px; opacity: 1; }
  .shift { display: flex; align-items: center; }
  .shift button { width: 40px; height: 44px; display: grid; place-items: center; }
  .shift button:hover:not(:disabled) { background: rgb(0 0 0 / .12); }
  .none { padding: 10px 6px; }
  .new { width: 100%; justify-content: flex-start; margin-top: 8px; }
  @media (pointer: coarse) { .grip { width: 40px; opacity: .6; } }
  @media (min-width: 760px) and (max-width: 960px) {
    .strips { padding-inline: 4px; }
    .strip { grid-template-columns: 22px minmax(0, 1fr); padding-left: 12px; padding-right: 0; }
    .len { grid-column: 2; font-size: 16px; }
    .place b { font-size: 13px; }
    .grip { width: 32px; }
  }
</style>
