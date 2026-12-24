<script lang="ts">
  import { onMount } from 'svelte'
  import { LIMITS, type AiRequest, type AiTake } from '../../../shared/ai'
  import { learnPeople, toTakeDraft } from '../core/draft'
  import { formatHeading } from '../core/heading'
  import { firstPart, parseTake } from '../core/takes'
  import type { Lang } from '../core/types'
  import type { AiProvider } from '../platform/ai'
  import { findDictation, type Dictation } from '../platform/dictation'
  import type { Session } from '../state/session.svelte'
  import Icon from './Icon.svelte'
  import { reveal } from './motion'

  let { session, ai, context, call, busy, seconds, ondone }: {
    session: Session; ai: AiProvider | null | undefined; context: () => Pick<AiRequest, 'lang' | 'title' | 'characters' | 'locations' | 'people'>
    call: <T>(fn: (signal: AbortSignal) => Promise<T>) => Promise<T | null>; busy: AbortController | null; seconds: number; ondone: () => void
  } = $props()

  let guess = $state('')
  let lang = $state<Lang>('de')
  let mic = $state.raw<Dictation | null>(null)
  let listening = $state(false)
  let error = $state('')
  /** Text und Vorschlag liegen beim Skript und überleben jeden Wechsel der Ansicht. */
  const talk = $derived(session.talk)
  const take = $derived(talk.take)
  let ending = $state(false)
  /** Zeile, deren Person gerade gewählt wird, als „Szene:Zeile“ */
  let picking = $state('')
  let fresh = $state('')

  const names = $derived([...new Set([...(take?.characters.map((c) => c.name) ?? []), ...session.info.cast.map((c) => c.name)])])
  const unsure = $derived(take ? take.scenes.reduce((n, s) => n + s.lines.filter((l) => l.type === 'dialogue' && !l.sure).length, 0) : 0)
  /** Ohne genannten Ort geht die aktuelle Szene weiter. */
  const joins = $derived.by(() => { void session.info; return !!take && !take.scenes[0]?.heading.location && !!session.joinable })

  $effect(() => {
    let off = () => {}
    let gone = false
    let own: Dictation | null = null
    const book = session.talk
    void findDictation(ai ?? null).then((d) => {
      if (gone) return
      mic = own = d
      off = d?.listen({ text: (t) => { book.text = book.text ? book.text + t : t.trimStart() }, partial: (t) => { guess = t }, active: (on) => { listening = on; if (on) error = '' }, error: (m) => { error = m } }) ?? off
    })
    // Erst das letzte Tonstück abwarten, dann abmelden: Auch wer mittendrin die Ansicht wechselt, verliert nichts.
    return () => { gone = true; void Promise.resolve(own?.stop()).then(() => off()) }
  })
  onMount(() => { lang = session.lang })
  // Auch ein Neustart der App soll Eingesprochenes nicht kosten.
  const key = $derived(`skriptkid-talk-${session.id}`)
  onMount(() => { try { talk.text ||= localStorage.getItem(key) ?? '' } catch { /* ohne Speicher geht es auch */ } })
  $effect(() => { const t = talk.text; try { if (t) localStorage.setItem(key, t); else localStorage.removeItem(key) } catch { /* siehe oben */ } })

  async function sort() {
    if (ending) return
    // Das letzte Stück ist oft noch unterwegs, es gehört dazu.
    ending = true
    await mic?.stop()
    ending = false
    if (!talk.text.trim()) return
    const [text, rest] = firstPart(talk.text.trim(), LIMITS.instruction)
    error = ''; picking = ''
    if (!ai) {
      const t = parseTake(text, session.info.cast.map((c) => c.name))
      if (t.scenes.length) talk.take = t; else error = 'Hier steht noch nichts, was sich ordnen lässt.'
      return
    }
    const cur = session.scene
    const r = await call((s) => ai!.run('speak', { ...context(), instruction: text, before: cur ? cur.title : undefined }, s))
    if (r) { talk.rest = rest; talk.take = r }
  }
  function assign(scene: number, line: number, name: string) {
    const clean = name.trim().toUpperCase()
    if (!take || !clean) return
    const l = take.scenes[scene]!.lines[line]!
    l.speaker = clean; l.sure = true
    if (!take.characters.some((c) => c.name === clean)) take.characters.push({ name: clean, description: '', speaks: true, pitch: 'offen' })
    picking = ''; fresh = ''
  }
  function apply() {
    if (!take) return
    const t = $state.snapshot(take) as AiTake
    const spoken = new Set(t.scenes.flatMap((s) => s.lines.map((l) => l.speaker)))
    learnPeople(session.cast, t.characters.filter((c) => spoken.has(c.name) || c.description))
    session.insertScenes(t.scenes.map((s) => toTakeDraft(s, t.characters, session.lang)), joins)
    talk.take = null; talk.text = talk.rest; talk.rest = ''
    // Bei einem langen Diktat geht es gleich mit dem Rest weiter.
    if (!talk.text) ondone()
  }
</script>

{#if !take}
  <label for="talk"><h2>Sprich deine Idee ein</h2></label>
  <div class="field">
    <textarea id="talk" rows="9" bind:value={talk.text} disabled={!!busy} placeholder="Nachts in der Leitstelle. Juna, 28, sieht auf dem Monitor Oskar an der alten Haltestelle. Sie funkt Tarek an. Juna sagt: Bist du noch auf der Straße? Ich hab seit elf Minuten Feierabend. Wie weit ist es von dir bis zum Deich?"></textarea>
    {#if guess}<p class="quiet" aria-live="polite">{guess}</p>{/if}
  </div>
  <div class="row">
    {#if busy}
      <button class="btn" onclick={() => busy?.abort()}><Icon name="stop" size={18} />Abbrechen</button>
      <p class="quiet" role="status">Claude ordnet, {seconds} s</p>
    {:else}
      {#if mic}
        <button class={['btn', { main: !talk.text.trim() || listening }]} aria-pressed={listening} onclick={() => (listening ? mic!.stop() : mic!.start(lang, session.info.cast.map((c) => c.name)))}><Icon name={listening ? 'stop' : 'mic'} size={18} />{listening ? 'Fertig' : 'Einsprechen'}</button>
        <select aria-label="Sprache, in der du sprichst" bind:value={lang} disabled={listening}><option value="de">Deutsch</option><option value="en">Englisch</option></select>
      {/if}
      {#if !mic || talk.text.trim() || listening}<button class={['btn', { main: !listening }]} disabled={(!talk.text.trim() && !listening) || ending} onclick={sort}>{ending ? 'Einen Moment …' : 'Als Skript ordnen'}</button>{/if}
    {/if}
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <ul class="how quiet">
    <li>Erzähl erst Ort, Personen und was passiert. Dann spiel den Dialog durch, dein Wortlaut bleibt.</li>
    <li>„Juna sagt“ hilft bei der Zuordnung, muss aber nicht sein. Unsichere Stellen prüfst du mit einem Tipp.</li>
    {#if ai === null}<li>Ohne Claude erkennt die App nur angesagte Namen.</li>{/if}
    {#if !mic}<li>Zum Diktieren die Mikrofontaste deiner Tastatur nehmen.</li>{/if}
  </ul>
{:else}
  <div class="take" {@attach reveal({ children: '.line' })}>
    <p class={['line', 'check', { open: unsure }]} role="status">{unsure ? `${unsure} ${unsure === 1 ? 'Replik ist' : 'Repliken sind'} geraten. Tippe auf den Namen, um sie zuzuordnen.` : 'Alle Repliken sind zugeordnet. Tippe auf einen Namen, um ihn zu ändern.'}</p>
    {#each take.scenes as s, si (si)}
      <section class="paper line">
        <h3>{si === 0 && joins ? `Weiter in Szene ${session.joinable?.number ?? ''}` : formatHeading(s.heading, session.lang)}</h3>
        {#each s.lines as l, li (li)}
          {#if l.type === 'dialogue'}
            <div class="cue">
              <button class={{ unsure: !l.sure }} aria-expanded={picking === `${si}:${li}`} aria-label="{l.speaker || 'Unbekannt'}{l.sure ? '' : ', geraten'}. Person ändern" onclick={() => { picking = picking === `${si}:${li}` ? '' : `${si}:${li}` }}>{l.speaker || 'WER?'}{l.sure ? '' : ' ?'}</button>
              {#if picking === `${si}:${li}`}
                <div class="pick">
                  {#each names as n (n)}<button class="btn" aria-pressed={n === l.speaker && l.sure} onclick={() => assign(si, li, n)}>{n}</button>{/each}
                  <form onsubmit={(e) => { e.preventDefault(); assign(si, li, fresh) }}><input bind:value={fresh} placeholder="Neue Person" aria-label="Neue Person" /></form>
                </div>
              {/if}
              {#if l.note}<p class="note">({l.note})</p>{/if}
              <p class="say">{l.text}</p>
            </div>
          {:else}<p class={l.type}>{l.text}</p>{/if}
        {/each}
      </section>
    {/each}
    {#if take.characters.length}
      <section class="line"><h3>Personen</h3><ul>{#each take.characters as c (c.name)}<li><b>{c.name}</b><span class="quiet">{c.description}</span></li>{/each}</ul></section>
    {/if}
    {#each [{ t: 'Komparsen', v: take.scenes.flatMap((s) => s.extras) }, { t: 'Requisiten', v: take.scenes.flatMap((s) => s.props) }] as g (g.t)}
      {#if g.v.length}<section class="line"><h3>{g.t}</h3><p>{[...new Set(g.v)].join(', ')}</p></section>{/if}
    {/each}
  </div>
  {#if talk.rest}<p>Das Diktat ist lang, das hier ist der erste Teil. Der Rest steht danach wieder im Textfeld.</p>{/if}
  <div class="row sticky">
    <button class="btn main" onclick={apply}>Ins Skript übernehmen</button>
    <button class="btn" onclick={() => { talk.take = null; talk.rest = '' }}>Zurück zum Text</button>
  </div>
{/if}

<style>
  h2 { font-size: 22px; }
  h3 { font-size: 15px; margin-bottom: 5px; }
  .field { display: grid; gap: 6px; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .row select { width: auto; }
  .how { display: grid; gap: 8px; }
  .sticky { position: sticky; bottom: 0; background: var(--panel); padding: 12px 0; margin-bottom: -20px; z-index: 1; }
  .take { display: grid; gap: 16px; }
  .check.open { color: var(--red); font-weight: 700; }
  .paper { background: var(--paper); padding: 16px 14px; font: 13px/1.35 'Courier Prime', monospace; font-feature-settings: normal; }
  .paper h3 { font: inherit; font-weight: 700; }
  .paper p { white-space: pre-wrap; }
  .paper > p, .cue { margin-top: .95em; }
  .paper .transition { text-align: right; }
  .cue > button { min-height: 32px; margin-left: 9ch; padding: 0 1ch; font: inherit; text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 4px; }
  .cue > button.unsure { color: var(--red); font-weight: 700; text-decoration-thickness: 2px; }
  .note { padding-left: 7ch; }
  .say { padding: 0 2ch 0 4ch; }
  .pick { display: flex; flex-wrap: wrap; gap: 4px; padding: 6px 0 10px; font-family: 'Ronzino', sans-serif; }
  .pick form { flex: 1 1 130px; }
  .pick [aria-pressed='true'] { background: var(--ink); color: light-dark(#fff, #111); }
  li { text-wrap: pretty; }
  .take li { display: grid; padding: 6px 0; border-bottom: 1px solid var(--rule); }
</style>
