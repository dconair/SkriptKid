<script lang="ts">
  import { onMount } from 'svelte'
  import gsap from 'gsap'
  import { shotSvg } from '../core/sketch'
  import { clock, timeline, type Beat } from '../core/timing'
  import { castVoices, VOICES } from '../core/voices'
  import { Interrupted, type SpeechProvider, type SpeechStatus } from '../platform/speech'
  import type { Session } from '../state/session.svelte'
  import Icon from './Icon.svelte'
  import { cameraMove } from './motion'

  let { session, scenes, speech, onclose }: { session: Session; scenes: string[]; speech: SpeechProvider | null; onclose: () => void } = $props()

  /** Pausen bis zu dieser Länge gehen als Lücke zwischen zwei Repliken durch, damit das Gespräch im Fluss bleibt. */
  const GAP = 1.2
  const measured = new Map<string, number>()
  let version = $state(0)
  const line = $derived.by(() => { void version; return timeline(session.project(), scenes, measured) })
  interface Step { shot: number; beat: Beat; start: number; seconds: number }
  const steps = $derived.by(() => {
    const out: Step[] = []
    line.shots.forEach((s, shot) => {
      let start = s.start
      for (const beat of s.beats) { const seconds = beat.kind === 'line' ? beat.line.seconds : beat.seconds; out.push({ shot, beat, start, seconds }); start += seconds }
    })
    return out
  })
  const toneOf = $derived(new Map(scenes.flatMap((id) => { const s = session.info.scenes.find((x) => x.id === id); return (session.shots[id] ?? []).map((x) => [x.id, s?.tone ?? 'innen-tag'] as const) })))
  const people = $derived([...new Set(steps.flatMap((s) => (s.beat.kind === 'line' && s.beat.line.character ? [s.beat.line.character] : [])))])

  let dialog: HTMLDialogElement
  let frame: HTMLDivElement
  let index = $state(0)
  let pos = $state(0)
  let playing = $state(false)
  let caption = $state<{ who: string; text: string } | null>(null)
  let voiceOn = $state(true)
  let showVoices = $state(false)
  let status = $state.raw<SpeechStatus>({ loading: false, share: 0, waiting: false })
  let note = $state('')
  let run = 0
  let raf = 0

  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
  const shot = $derived(line.shots[index])

  onMount(() => {
    dialog.showModal()
    // Einmal vergeben, bleibt die Stimme bei der Figur, auch wenn später jemand dazukommt.
    const given = castVoices([...new Set([...session.info.cast.map((c) => c.name), ...people])], session.cast)
    for (const [n, voice] of Object.entries(given)) if (session.cast[n]?.voice !== voice) { session.cast[n] = { ...session.cast[n], voice }; session.touch() }
    const off = speech?.watch((s) => { status = s })
    void play(0)
    return () => { off?.(); halt() }
  })

  const voiceOf = (name: string) => session.cast[name]?.voice ?? VOICES[0]!.id

  function track(step: Step) {
    cancelAnimationFrame(raf)
    const t0 = performance.now()
    const tick = () => { pos = Math.min(step.start + step.seconds, step.start + (performance.now() - t0) / 1000); raf = requestAnimationFrame(tick) }
    tick()
  }
  function show(step: Step) {
    if (step.shot !== index || !playing) {
      index = step.shot
      const s = line.shots[step.shot]!
      requestAnimationFrame(() => { if (frame) cameraMove(frame, s.shot.move, s.seconds) })
    }
    caption = step.beat.kind === 'line' ? { who: step.beat.line.character, text: step.beat.line.text } : null
    track(step)
  }

  async function play(from: number) {
    halt()
    const mine = ++run
    const queue = steps
    let i = queue.findIndex((s) => s.shot >= from)
    if (i < 0) return
    index = -1
    note = ''
    let first = true
    while (i < queue.length && mine === run) {
      const step = queue[i]!
      // In Pausen schon die nächsten Repliken rechnen
      if (voiceOn) speech?.prepare(queue.slice(i).flatMap((s) => (s.beat.kind === 'line' ? [{ text: s.beat.line.text, voice: voiceOf(s.beat.line.character) }] : [])), session.lang)
      if (step.beat.kind === 'pause' || !speech || !voiceOn) {
        show(step); playing = true
        await wait(step.seconds * 1000)
        i++
        continue
      }
      // Zusammenhängende Repliken in einem Zug sprechen lassen
      const group: { at: number; gap: number }[] = []
      let gap = 0
      let k = i
      for (; k < queue.length; k++) {
        const b = queue[k]!.beat
        if (b.kind === 'line') { group.push({ at: k, gap }); gap = 0 } else { if (gap + b.seconds > GAP) break; gap += b.seconds }
      }
      if (first) { show(step); playing = true }
      first = false
      let done = i
      try {
        await speech.speak(
          group.map(({ at, gap: g }) => { const b = queue[at]!.beat as Extract<Beat, { kind: 'line' }>; return { text: b.line.text, voice: voiceOf(b.line.character), gapMs: g * 1000 } }),
          session.lang,
          (n, seconds) => { if (mine !== run) return; const at = group[n]!.at; const s = queue[at]!; if (s.beat.kind === 'line') measured.set(s.beat.line.elementId, seconds); show({ ...s, seconds }); playing = true },
          (n) => { done = group[n]!.at + 1 },
        )
        i = k
      } catch (e) {
        if (mine !== run) return
        if (e instanceof Interrupted) { stop(); return }
        note = `${(e as Error).message} Das Animatic läuft stumm weiter.`
        voiceOn = false
        // Dort weitermachen, wo die Stimme ausfiel, nicht am Anfang des Gesprächs.
        i = Math.max(i, done)
      }
    }
    if (mine === run) { stop(); index = Math.max(0, line.shots.length - 1); pos = line.seconds }
  }
  function halt() { run++; cancelAnimationFrame(raf); speech?.stop(); if (frame) gsap.killTweensOf(frame) }
  function stop() { halt(); playing = false; version++ }
  function jump(i: number) {
    const to = Math.max(0, Math.min(line.shots.length - 1, i))
    if (playing) { void play(to); return }
    index = to; pos = line.shots[to]!.start; caption = null
    if (frame) { gsap.killTweensOf(frame); gsap.set(frame, { scale: 1, xPercent: 0, yPercent: 0 }) }
  }
  function keys(e: KeyboardEvent) {
    if ((e.target as HTMLElement).closest('select, input')) return
    if (e.key === ' ' && !(e.target as HTMLElement).closest('button')) { e.preventDefault(); playing ? stop() : void play(index >= line.shots.length - 1 ? 0 : Math.max(0, index)) }
    if (e.key === 'ArrowLeft') jump(index - 1)
    if (e.key === 'ArrowRight') jump(index + 1)
  }
  function assign(name: string, id: string) {
    session.cast[name] = { ...session.cast[name], voice: id }
    session.touch()
    session.elements.forEach((e) => measured.delete(e.id))
  }
  async function sample(name: string) {
    speech?.unlock()
    stop()
    const l = steps.find((s) => s.beat.kind === 'line' && s.beat.line.character === name)?.beat
    if (l?.kind === 'line') await speech?.speak([{ text: l.line.text, voice: voiceOf(name), gapMs: 0 }], session.lang, () => {}, () => {}).catch((e) => { if (!(e instanceof Interrupted)) note = (e as Error).message })
  }
</script>

<svelte:window onkeydown={keys} />
<dialog bind:this={dialog} {onclose} aria-label="Animatic">
  <div class="screen">
    <div class="mask"><div class="frame" bind:this={frame}>{#if shot}{@html shotSvg(shot.shot, session.looks, false)}{/if}</div></div>
    <p class="sub" aria-live="off">{#if caption}<b>{caption.who}</b> {caption.text}{:else if shot}<span>{shot.shot.caption}</span>{/if}</p>
  </div>
  <div class="line">
    <div class={['track', { dense: line.shots.length > 40 }]}>
      {#each line.shots as s, i (s.shot.id)}
        <button class={[toneOf.get(s.shot.id), { on: i === index }]} style:flex-grow={s.seconds} aria-label="Zu Bild {i + 1} springen" onclick={() => jump(i)}></button>
      {/each}
      <span class="head" style:left="{(pos / Math.max(0.1, line.seconds)) * 100}%"></span>
    </div>
    <div class="controls">
      <button class="icon" aria-label="Voriges Bild" onclick={() => jump(index - 1)}><Icon name="left" /></button>
      <!-- svelte-ignore a11y_autofocus -->
      <button class="icon play" autofocus aria-label={playing ? 'Anhalten' : 'Abspielen'} onclick={() => { speech?.unlock(); if (playing) stop(); else void play(index >= line.shots.length - 1 ? 0 : Math.max(0, index)) }}><Icon name={playing ? 'stop' : 'play'} /></button>
      <button class="icon" aria-label="Nächstes Bild" onclick={() => jump(index + 1)}><Icon name="right" /></button>
      <span class="time">{clock(pos)} / {clock(line.seconds)}</span>
      {#if speech}
        <label class="check"><input type="checkbox" checked={voiceOn} onchange={(e) => { voiceOn = e.currentTarget.checked; stop() }} /> Stimmen</label>
        {#if people.length}<button class="btn" aria-expanded={showVoices} onclick={() => { stop(); showVoices = !showVoices }}><Icon name="voice" size={18} />Besetzung</button>{/if}
      {/if}
      <button class="icon end" aria-label="Schließen" onclick={() => dialog.close()}><Icon name="close" /></button>
    </div>
    {#if voiceOn && status.loading}<p class="note" role="status">Stimmen werden geladen, {Math.round(status.share * 100)} %</p>{:else if voiceOn && status.waiting}<p class="note" role="status">Die nächste Zeile wird gerade eingesprochen …</p>{/if}
    {#if note}<p class="note" role="alert">{note}</p>{/if}
    {#if !speech}<p class="note">In dieser Ansicht gibt es keine Stimmen. Das Animatic läuft mit geschätzter Dauer und Untertiteln.</p>{/if}
    {#if showVoices}
      <div class="voices">
        {#each people as n (n)}
          <div><label for="v-{n}">{n}</label>
            <select id="v-{n}" value={voiceOf(n)} onchange={(e) => assign(n, e.currentTarget.value)}>{#each VOICES as v (v.id)}<option value={v.id}>{v.label}</option>{/each}</select>
            <button class="icon" aria-label="{n} anhören" onclick={() => sample(n)}><Icon name="play" size={18} /></button></div>
        {/each}
        <p class="note">Künstlich erzeugte Stimmen (Supertonic 3). Sie rechnen auf deinem Gerät, sprechen Deutsch und Englisch und kosten nichts.</p>
      </div>
    {/if}
  </div>
</dialog>

<style>
  /* Vorführraum: immer dunkel, unabhängig vom Farbschema */
  dialog[open] { --panel: #292929; --raised: #373737; --field: #1f1f1f; --ink: #ededeb; --muted: #b6b6b4; --rule: rgb(255 255 255 / .16); --red: #ff7660; color-scheme: dark; display: grid; grid-template: minmax(0, 1fr) auto / minmax(0, 1fr); width: 100vw; height: 100dvh; background: #141414; color: #ededeb; padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom); }
  .screen { display: grid; grid-template-rows: minmax(0, 1fr) auto; justify-items: center; align-items: center; padding: 20px 20px 0; container-type: size; }
  .mask { overflow: hidden; background: #fff; width: min(100cqw - 0px, (100cqh - 96px) * 16 / 9); aspect-ratio: 16 / 9; }
  .frame { width: 100%; height: 100%; will-change: transform; }
  .frame :global(svg) { width: 100%; height: 100%; }
  .sub { width: min(100%, 860px); min-height: 84px; padding: 12px 8px; text-align: center; font-size: clamp(16px, 1.5vw, 21px); line-height: 1.35; text-wrap: balance; }
  .sub b { margin-right: 8px; }
  .sub span { color: #b6b6b4; }
  .line { padding: 0 20px 14px; }
  .track { position: relative; display: flex; gap: 2px; height: 34px; }
  .track.dense { gap: 0; }
  .track button { flex: 1 1 0; min-width: 0; background: var(--innen-tag); opacity: .5; }
  .track button.aussen-tag { background: var(--aussen-tag); }
  .track button.innen-nacht { background: var(--innen-nacht); }
  .track button.aussen-nacht { background: var(--aussen-nacht); }
  .track button.on, .track button:hover { opacity: 1; }
  .head { position: absolute; top: -5px; bottom: -5px; width: 3px; margin-left: -1px; background: #ff4a30; pointer-events: none; }
  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 10px; }
  .controls :global(.btn:hover:not(:disabled)), .icon:hover:not(:disabled) { background: #4a4a4a; }
  .play { background: #ededeb; color: #111; }
  .play:hover:not(:disabled) { background: #fff; color: #111; }
  .time { margin: 0 12px; }
  .end { margin-left: auto; }
  .check { display: flex; align-items: center; gap: 8px; min-height: 40px; margin-right: 8px; }
  .check input { width: 20px; height: 20px; accent-color: #ededeb; }
  .note { color: #c9c9c7; font-size: 13px; margin-top: 8px; max-width: 72ch; }
  .voices { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 8px 24px; margin-top: 12px; max-height: 32vh; overflow: auto; }
  .voices div { display: grid; grid-template-columns: 1fr 1.3fr 40px; align-items: center; gap: 8px; }
  .voices .note { grid-column: 1 / -1; }
</style>
