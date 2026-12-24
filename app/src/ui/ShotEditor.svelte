<script lang="ts">
  import { onMount } from 'svelte'
  import { ANGLES, MOVES, SET_LABELS, SIZES } from '../core/shots'
  import { shotSvg } from '../core/sketch'
  import { textOf, type SetPiece, type Shot, type Stroke } from '../core/types'
  import type { Session } from '../state/session.svelte'
  import Icon from './Icon.svelte'

  let { session, scene, index = $bindable(), label, busy, ondraw, onclose, onremove }: { session: Session; busy: string; ondraw?: (id: string) => void; scene: string; index: number; label: (i: number) => string; onclose: () => void; onremove: () => void } = $props()

  let dialog: HTMLDialogElement
  let pad: HTMLDivElement
  let tool = $state<Stroke['tone']>('tusche')
  let live = $state.raw<[number, number][]>([])
  let error = $state('')
  let person = $state('')
  const list = $derived(session.shots[scene]!)
  const shot = $derived(list[index]!)
  const names = $derived(session.info.cast.map((c) => c.name).filter((n) => !shot.figures.some((f) => f.name === n)))
  const source = $derived(session.elements.filter((e) => shot.covers.includes(e.id)))
  const WIDTH = { tusche: 3, marker: 18, weiss: 14 }

  onMount(() => { dialog.showModal() })
  const change = (patch: Partial<Shot>) => {
    // Ändert sich der Inhalt, passt die alte Beschreibung fürs Bildmodell nicht mehr.
    const stale = ['size', 'angle', 'figures', 'set', 'caption', 'exterior', 'night'].some((k) => k in patch)
    session.shots[scene]![index] = { ...shot, ...(stale && { picture: undefined }), ...patch }
    session.touch()
  }
  const point = (e: PointerEvent): [number, number] => {
    const b = pad.getBoundingClientRect()
    return [Math.round(((e.clientX - b.left) / b.width) * 6400) / 10, Math.round(((e.clientY - b.top) / b.height) * 3600) / 10]
  }
  /** Punkte zu einer weichen Linie verbinden */
  const path = (p: [number, number][]) => {
    if (p.length < 3) return p.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('') + (p.length === 1 ? `L${p[0]![0] + 0.1} ${p[0]![1]}` : '')
    let d = `M${p[0]![0]} ${p[0]![1]}`
    for (let i = 1; i < p.length - 1; i++) { const [x, y] = p[i]!, [nx, ny] = p[i + 1]!; d += `Q${x} ${y} ${Math.round((x + nx) * 5) / 10} ${Math.round((y + ny) * 5) / 10}` }
    return d
  }
  /** Nur ein Zeiger zeichnet; Handballen und zweiter Finger bleiben draußen. Ein Stift löst eine Berührung ab. */
  let pointer: { id: number; type: string } | null = null
  function down(e: PointerEvent) {
    if (e.button || (pointer && !(e.pointerType === 'pen' && pointer.type === 'touch'))) return
    pointer = { id: e.pointerId, type: e.pointerType }
    e.preventDefault()
    pad.setPointerCapture(e.pointerId)
    live = [point(e)]
  }
  function movePen(e: PointerEvent) {
    if (!live.length || e.pointerId !== pointer?.id) return
    const more = (e.getCoalescedEvents?.() ?? []).map(point)
    const add = more.length ? more : [point(e)]
    live = [...live, ...add.filter(([x, y]) => Math.hypot(x - live[live.length - 1]![0], y - live[live.length - 1]![1]) > 1)]
  }
  function up(e: PointerEvent) {
    if (e.pointerId !== pointer?.id) return
    pointer = null
    if (live.length) change({ strokes: [...shot.strokes, { d: path(live), w: WIDTH[tool], tone: tool }] })
    live = []
  }
  const preview = $derived(live.length ? { ...shot, strokes: [...shot.strokes, { d: path(live), w: WIDTH[tool], tone: tool }] } : shot)

  async function pickImage(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    error = ''
    try {
      const bmp = await createImageBitmap(file)
      const c = document.createElement('canvas')
      c.width = 1280; c.height = 720
      const k = Math.max(1280 / bmp.width, 720 / bmp.height)
      const g = c.getContext('2d')!
      g.fillStyle = '#fff'; g.fillRect(0, 0, 1280, 720)
      g.drawImage(bmp, (1280 - bmp.width * k) / 2, (720 - bmp.height * k) / 2, bmp.width * k, bmp.height * k)
      change({ image: c.toDataURL('image/jpeg', 0.82), drawn: undefined })
    } catch { error = 'Dieses Bild lässt sich nicht lesen. Nimm JPG, PNG oder WebP.' }
  }
  function swap(d: -1 | 1) {
    const to = index + d
    const next = [...list]
    ;[next[index], next[to]] = [next[to]!, next[index]!]
    session.shots[scene] = next
    index = to
    session.touch()
  }
  function addPerson(name: string) {
    if (!name.trim() || shot.figures.length >= 5) return
    const x = [0.5, 0.28, 0.74, 0.12, 0.9][shot.figures.length]!
    change({ figures: [...shot.figures, { name: name.trim().toUpperCase(), x, facing: x < 0.5 ? 'rechts' : x > 0.5 ? 'links' : 'kamera', pose: 'steht' }] })
    person = ''
  }
  const setFigure = (i: number, p: Partial<Shot['figures'][number]>) => change({ figures: shot.figures.map((f, k) => (k === i ? { ...f, ...p } : f)) })
  const toggle = (s: SetPiece) => change({ set: shot.set.includes(s) ? shot.set.filter((x) => x !== s) : [...shot.set, s].slice(-4) })
</script>

<dialog bind:this={dialog} onclose={onclose} aria-label="Bild {label(index)}">
  <div class="stage">
    <div class="bar">
      <h2>Bild {label(index)}</h2>
      <button class="icon" aria-label="Vorheriges Bild" disabled={index === 0} onclick={() => index--}><Icon name="left" /></button>
      <button class="icon" aria-label="Nächstes Bild" disabled={index >= list.length - 1} onclick={() => index++}><Icon name="right" /></button>
      <button class="icon end" aria-label="Schließen" onclick={() => dialog.close()}><Icon name="close" /></button>
    </div>
    <div class="pad" bind:this={pad} role="img" aria-label="Zeichenfläche: {shot.caption}" onpointerdown={down} onpointermove={movePen} onpointerup={up} onpointercancel={up}>{@html shotSvg(preview, session.looks)}</div>
    <div class="bar">
      <button class="btn" aria-pressed={tool === 'tusche'} onclick={() => (tool = 'tusche')}><Icon name="pen" size={18} />Stift</button>
      <button class="btn" aria-pressed={tool === 'marker'} onclick={() => (tool = 'marker')}><Icon name="marker" size={18} />Marker</button>
      <button class="btn" aria-pressed={tool === 'weiss'} onclick={() => (tool = 'weiss')}>Deckweiß</button>
      <button class="icon" aria-label="Letzten Strich zurücknehmen" disabled={!shot.strokes.length} onclick={() => change({ strokes: shot.strokes.slice(0, -1) })}><Icon name="undo" /></button>
      {#if ondraw && (!shot.image || shot.drawn)}<button class="btn end" disabled={!!busy} onclick={() => ondraw(shot.id)}><Icon name="pen" size={18} />{busy || (shot.drawn ? 'Neu zeichnen lassen' : 'Zeichnen lassen')}</button>{/if}
      <label class={['btn', { end: !ondraw || (shot.image && !shot.drawn) }]}><Icon name="image" size={18} />{shot.image ? 'Bild tauschen' : 'Eigenes Bild'}<input class="sr" type="file" accept="image/*" onchange={pickImage} /></label>
      {#if shot.image}<button class="btn" onclick={() => change({ image: undefined, drawn: undefined })}>Zurück zur Skizze</button>{/if}
    </div>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if source.length}
      <section class="source"><h3>Diese Stelle im Skript</h3>{#each source as e (e.id)}<p class={e.type}>{textOf(e)}</p>{/each}</section>
    {/if}
  </div>

  <div class="props">
    <fieldset>
      <legend>Einstellungsgröße</legend>
      <div class="sizes">{#each SIZES as s (s.id)}<button aria-pressed={shot.size === s.id} title="{s.label} ({s.en})" onclick={() => change({ size: s.id })}>{s.label}</button>{/each}</div>
    </fieldset>
    <div class="two">
      <label><span class="label">Perspektive</span><select value={shot.angle} onchange={(e) => change({ angle: e.currentTarget.value as Shot['angle'] })}>{#each ANGLES as a (a.id)}<option value={a.id}>{a.label}</option>{/each}</select></label>
      <label><span class="label">Kamera</span><select value={shot.move} onchange={(e) => change({ move: e.currentTarget.value as Shot['move'] })}>{#each MOVES as m (m.id)}<option value={m.id}>{m.label}</option>{/each}</select></label>
    </div>
    <label><span class="label">Was man sieht</span><textarea rows="2" value={shot.caption} oninput={(e) => change({ caption: e.currentTarget.value })}></textarea></label>

    <fieldset>
      <legend>Personen im Bild</legend>
      {#each shot.figures as g, i (g.name + i)}
        <div class="figure">
          <b>{g.name}</b>
          <input type="range" min="0.05" max="0.95" step="0.01" value={g.x} aria-label="Position von {g.name}" oninput={(e) => setFigure(i, { x: Number(e.currentTarget.value) })} />
          <button class="icon" aria-label="{g.name} entfernen" onclick={() => change({ figures: shot.figures.filter((_, k) => k !== i) })}><Icon name="close" size={16} /></button>
          <select aria-label="Blickrichtung von {g.name}" value={g.facing} onchange={(e) => setFigure(i, { facing: e.currentTarget.value as typeof g.facing })}><option value="kamera">Zur Kamera</option><option value="links">Nach links</option><option value="rechts">Nach rechts</option><option value="weg">Von hinten</option></select>
          <select aria-label="Haltung von {g.name}" value={g.pose} onchange={(e) => setFigure(i, { pose: e.currentTarget.value as typeof g.pose })}><option value="steht">Steht</option><option value="sitzt">Sitzt</option><option value="geht">Geht</option><option value="liegt">Liegt</option></select>
        </div>
      {/each}
      <form class="add" onsubmit={(e) => { e.preventDefault(); addPerson(person) }}>
        {#each names.slice(0, 4) as n (n)}<button type="button" class="btn" onclick={() => addPerson(n)}><Icon name="plus" size={16} />{n}</button>{/each}
        <input bind:value={person} placeholder="Andere Person" aria-label="Andere Person hinzufügen" />
      </form>
    </fieldset>

    <fieldset>
      <legend>Kulisse, bis zu vier</legend>
      <div class="set">{#each Object.entries(SET_LABELS) as [id, name] (id)}<button aria-pressed={shot.set.includes(id as SetPiece)} onclick={() => toggle(id as SetPiece)}>{name}</button>{/each}</div>
      <div class="checks">
        <label><input type="checkbox" checked={shot.exterior} onchange={(e) => change({ exterior: e.currentTarget.checked })} /> Außen</label>
        <label><input type="checkbox" checked={shot.night} onchange={(e) => change({ night: e.currentTarget.checked })} /> Nacht</label>
      </div>
    </fieldset>
    <label><span class="label">Mindestdauer in Sekunden</span><input type="number" min="1" max="120" inputmode="numeric" value={shot.seconds ?? ''} placeholder="Aus dem Skript berechnet" onchange={(e) => { const n = e.currentTarget.valueAsNumber; change({ seconds: n > 0 ? Math.min(120, n) : undefined }) }} /></label>
    <div class="row">
      <button class="btn" disabled={index === 0} onclick={() => swap(-1)}><Icon name="left" size={18} />Früher</button>
      <button class="btn" disabled={index >= list.length - 1} onclick={() => swap(1)}>Später<Icon name="right" size={18} /></button>
      <button class="btn end" onclick={onremove}><Icon name="trash" size={18} />Löschen</button>
    </div>
  </div>
</dialog>

<style>
  dialog[open] { display: grid; grid-template-columns: minmax(0, 1fr) 360px; width: min(1240px, calc(100vw - 32px)); height: min(860px, calc(100dvh - 32px)); margin: auto; }
  .stage { display: grid; align-content: start; gap: 12px; padding: 14px 18px; overflow: auto; background: var(--desk); }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .end { margin-left: auto; }
  h2 { font-size: 22px; margin-right: 8px; }
  .pad { background: #fff; cursor: crosshair; touch-action: none; user-select: none; -webkit-user-select: none; }
  .pad :global(svg) { width: 100%; height: auto; pointer-events: none; }
  .btn[aria-pressed='true'], .sizes [aria-pressed='true'], .set [aria-pressed='true'] { background: var(--ink); color: light-dark(#fff, #111); }
  .source { background: var(--paper); padding: 16px 20px; font: 14px/1.3 'Courier Prime', monospace; font-feature-settings: normal; white-space: pre-wrap; }
  .source h3 { font: 500 13px/1.3 'Ronzino', sans-serif; color: var(--muted); margin-bottom: 10px; }
  .source p { max-width: 60ch; }
  .source .character { padding-left: 14ch; margin-top: .9em; text-transform: uppercase; }
  .source .parenthetical { padding-left: 9ch; }
  .source .dialogue { padding-left: 5ch; max-width: 40ch; }
  .source .action { margin-top: .9em; }
  .props { display: grid; gap: 18px; align-content: start; padding: 18px; overflow-y: auto; }
  fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
  legend { font-size: 13px; font-weight: 500; color: var(--muted); padding: 0; margin-bottom: 6px; }
  .sizes, .set { display: flex; flex-wrap: wrap; gap: 3px; }
  .sizes button, .set button { min-height: 34px; padding: 0 10px; background: var(--raised); font-size: 14px; border-radius: 2px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .figure { display: grid; grid-template-columns: 1fr 1fr 40px; gap: 6px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--rule); }
  .figure select:nth-of-type(2) { grid-column: 2 / 4; }
  .add { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .add input { flex: 1 1 140px; width: auto; }
  .checks { display: flex; gap: 20px; margin-top: 10px; }
  .checks label { display: flex; align-items: center; gap: 8px; min-height: 36px; }
  input[type='checkbox'] { width: 20px; height: 20px; accent-color: var(--ink); }
  input[type='range'] { width: 100%; accent-color: var(--ink); min-height: 32px; }
  .row { display: flex; gap: 6px; }
  .sr:focus-visible { outline: none; }
  label.btn:focus-within { outline: 2.5px solid var(--red); outline-offset: 2px; }
  @media (max-width: 860px) {
    dialog[open] { display: block; width: 100vw; height: 100dvh; overflow-y: auto; }
    .stage { padding: max(8px, env(safe-area-inset-top)) 12px 10px; overflow: visible; }
    .pad { width: 100%; max-width: calc((100dvh - 130px) * 16 / 9); margin: 0 auto; }
    .source { display: none; }
    .props { overflow: visible; padding-bottom: 60px; }
  }
  /* Das Bild bleibt beim Einstellen sichtbar, aber nur, wenn darunter genug Platz ist. */
  @media (max-width: 860px) and (min-height: 700px) { .stage { position: sticky; top: 0; z-index: 1; } }
</style>
