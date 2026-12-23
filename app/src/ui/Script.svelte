<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { EditorView } from 'prosemirror-view'
  import { FORMATS } from '../core/format'
  import { LABELS } from '../core/labels'
  import type { ElementType } from '../core/types'
  import { SHORTCUTS } from '../editor/commands'
  import { suggest, type Suggestion } from '../editor/suggest'
  import { isApple } from '../platform/host'
  import type { Session } from '../state/session.svelte'

  let { session, compact, onassist }: { session: Session; compact: boolean; onassist: () => void } = $props()

  let scroller: HTMLDivElement
  let mount: HTMLDivElement
  let width = $state(900)
  let focused = $state(false)
  let list = $state.raw<Suggestion[]>([])
  let pick = $state(0)
  let spot = $state<{ left: number; top: number } | null>(null)
  let dismissed = $state(-1)

  const f = $derived(FORMATS[session.format])
  const em = $derived(f.pageW / 12)
  const size = $derived(compact ? 16 : Math.min(17, Math.max(10, (width - (width < 720 ? 14 : 40)) / em)))
  const end = $derived(`${f.rows - session.layout.lastRow + (f.pageH - f.top - f.rows * 12) / 12}em`)
  const extra = $derived<ElementType[]>(['centered', 'note', ...(session.type === 'synopsis' || session.type === 'section' ? [session.type] : [])])
  const mod = isApple ? '⌘' : 'Strg+'

  $effect(() => { const paged = !compact; untrack(() => session.applyOptions(paged)) })
  $effect(() => {
    void session.tick
    if (!focused || session.pickerOpen) { list = []; return }
    const found = suggest(session.editor, session.lang)
    list = dismissed === session.elementIndex ? [] : found.items
    pick = found.exact ? -1 : 0
    requestAnimationFrame(place)
  })
  $effect(() => { if (dismissed !== session.elementIndex) dismissed = -1 })

  function place() {
    const v = session.view
    if (!v || compact || (!list.length && !session.pickerOpen)) { spot = null; return }
    const at = v.coordsAtPos(list[0]?.from ?? v.state.selection.from)
    const box = scroller.getBoundingClientRect()
    // Unten kein Platz? Dann nach oben öffnen, sonst bestätigt Enter etwas Unsichtbares.
    const height = (session.pickerOpen ? SHORTCUTS.length : list.length) * 32 + 8
    const below = at.bottom + 6 + height <= box.bottom
    spot = { left: Math.min(at.left - box.left, box.width - 260), top: (below ? at.bottom + 6 : at.top - height - 6) - box.top + scroller.scrollTop }
  }

  function accept(s: Suggestion) {
    const v = session.view!
    v.dispatch(v.state.tr.insertText(s.insert, s.from, s.to).scrollIntoView())
    v.focus()
  }
  function choose(t: ElementType) { session.pickerOpen = false; session.setElementType(t) }

  onMount(() => {
    const view = new EditorView(mount, {
      state: session.editor,
      dispatchTransaction: session.dispatch,
      attributes: { spellcheck: 'true', autocapitalize: 'sentences', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Drehbuch', 'aria-describedby': 'editor-hinweis', lang: session.lang },
      handleKeyDown(_v, e) {
        if (session.pickerOpen) {
          const n = SHORTCUTS.length
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { pick = (pick + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; return true }
          if (e.key === 'Enter' || e.key === 'Tab') { choose(SHORTCUTS[pick]!); return true }
          if (e.key === 'Escape') { session.pickerOpen = false; return true }
          session.pickerOpen = false
          return false
        }
        if (!list.length) {
          if (e.key === 'Escape') session.leaving = true
          else if (e.key !== 'Tab' && e.key !== 'Shift') session.leaving = false
          return false
        }
        if (e.key === 'ArrowDown') { pick = (pick + 1) % list.length; return true }
        if (e.key === 'ArrowUp') { pick = (Math.max(pick, 0) + list.length - 1) % list.length; return true }
        if (pick >= 0 && (e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) { accept(list[pick]!); return true }
        if (e.key === 'Escape') { dismissed = session.elementIndex; list = []; return true }
        return false
      },
      handleDOMEvents: {
        focus: () => { focused = true; session.leaving = false; return false },
        blur: () => { focused = false; setTimeout(() => { if (!focused) { list = []; session.pickerOpen = false } }, 150); return false },
      },
    })
    session.view = view
    const ro = new ResizeObserver(([e]) => { width = e!.contentRect.width })
    ro.observe(scroller)
    if (session.elementIndex) session.goTo(session.elementIndex, false)
    return () => { ro.disconnect(); if (session.view === view) session.view = null; view.destroy() }
  })
  $effect(() => { if (session.pickerOpen) { pick = 1; requestAnimationFrame(place) } })
  $effect(() => {
    const dom = session.view?.dom
    if (!dom) return
    if (spot && pick >= 0) { dom.setAttribute('aria-controls', 'vorschlaege'); dom.setAttribute('aria-activedescendant', `vorschlag-${pick}`) }
    else { dom.removeAttribute('aria-controls'); dom.removeAttribute('aria-activedescendant') }
  })
</script>

<div class="script">
  <p class="sr" id="editor-hinweis">Tab wechselt das Element. Mit Escape und danach Tab verlässt du den Text.</p>
  <div class="scroller" bind:this={scroller}>
    <div class="sheet {compact ? 'flow' : 'paged'}" bind:this={mount}
      style:font-size="{size}px" style:--page-w="{em}em" style:--page-left="{f.left / 12}em" style:--page-top="{f.top / 12}em" style:--page-end={end}></div>
    {#if spot && (list.length || session.pickerOpen)}
      <ul class="menu" id="vorschlaege" style:left="{spot.left}px" style:top="{spot.top}px" role="listbox" aria-label={session.pickerOpen ? 'Element wählen' : 'Vorschläge'}>
        {#if session.pickerOpen}
          {#each SHORTCUTS as t, i (t)}
            <li role="option" id="vorschlag-{i}" aria-selected={i === pick}><button tabindex="-1" onpointerdown={(e) => { e.preventDefault(); choose(t) }}>{LABELS[t]}<kbd>{mod}{i + 1}</kbd></button></li>
          {/each}
        {:else}
          {#each list as s, i (s.label)}
            <li role="option" id="vorschlag-{i}" aria-selected={i === pick}><button tabindex="-1" onpointerdown={(e) => { e.preventDefault(); accept(s) }}>{s.label}</button></li>
          {/each}
        {/if}
      </ul>
    {/if}
  </div>

  {#if compact && list.length}
    <div class="hints">
      {#each list as s (s.label)}<button onpointerdown={(e) => e.preventDefault()} onclick={() => accept(s)}>{s.label}</button>{/each}
    </div>
  {/if}
  <div class="bar">
    <div class="types" role="toolbar" aria-label="Element">
      {#each [...SHORTCUTS, ...extra] as t, i (t)}
        <button aria-pressed={session.type === t} title={i < 7 ? `${mod}${i + 1}` : undefined} onpointerdown={(e) => e.preventDefault()} onclick={() => choose(t)}>{LABELS[t]}</button>
      {/each}
    </div>
    {#if compact}
      <button class="btn main" onclick={onassist}>Beschreiben</button>
    {:else}
      <p class="quiet">{session.layout.pages} {session.layout.pages === 1 ? 'Seite' : 'Seiten'}, etwa {session.layout.pages} Min.</p>
    {/if}
  </div>
</div>

<style>
  .script { position: relative; display: flex; flex-direction: column; min-height: 0; height: 100%; }
  .scroller { position: relative; flex: 1; overflow: auto; overscroll-behavior: contain; }
  .sheet.paged { width: max-content; margin: 28px auto 60px; }
  .sheet.flow { min-height: 100%; background: var(--paper); }
  .menu { position: absolute; z-index: 5; min-width: 220px; max-width: 420px; background: var(--ink); color: light-dark(#fff, #111); padding: 4px; border-radius: 3px; }
  .menu button { display: flex; justify-content: space-between; gap: 24px; width: 100%; min-height: 32px; align-items: center; padding: 0 10px; border-radius: 2px; }
  .menu li[aria-selected='true'] button, .menu button:hover { background: light-dark(#4a4a4a, #cfcfcd); }
  kbd { font: inherit; opacity: .7; }
  .bar { display: flex; align-items: center; gap: 12px; background: var(--panel); padding: 0 14px 0 8px; min-height: 46px; }
  .types { display: flex; flex: 1; min-width: 0; overflow-x: auto; scrollbar-width: none; }
  .types::-webkit-scrollbar { display: none; }
  .types button { flex: none; min-height: 46px; padding: 0 9px; color: var(--muted); font-weight: 500; }
  .types button:hover { color: var(--ink); }
  .types button[aria-pressed='true'] { color: var(--ink); font-weight: 700; box-shadow: inset 0 3px 0 var(--red); }
  .types button:focus-visible { outline-offset: -3px; }
  .bar .quiet { flex: none; }
  .bar .btn { min-height: 36px; padding: 0 12px; }
  .hints { display: flex; gap: 1px; overflow-x: auto; background: var(--rule); scrollbar-width: none; }
  .hints button { flex: none; min-height: 44px; padding: 0 16px; background: var(--ink); color: light-dark(#fff, #111); font-weight: 500; }
</style>
