<script lang="ts">
  import { onDestroy } from 'svelte'
  import { cueNames } from '../core/character'
  import { textOf } from '../core/types'
  import { shotSvg } from '../core/sketch'
  import { AiError, type AiProvider } from '../platform/ai'
  import type { Session } from '../state/session.svelte'
  import EditList from './EditList.svelte'

  let { session, ai, onboard }: { session: Session; ai: AiProvider | null; onboard: () => void } = $props()
  const scene = $derived(session.scene)
  const shots = $derived(scene ? (session.shots[scene.id] ?? []) : [])
  let busy = $state<AbortController | null>(null)
  let error = $state('')
  onDestroy(() => busy?.abort())

  function set(key: 'props' | 'extras' | 'silent', v: string[]) {
    if (!scene) return
    session.meta(scene.id)[key] = v
    session.refresh()
  }
  const cues = (name: string) => {
    if (!scene) return 0
    return session.elements.slice(scene.from, scene.to).filter((e) => e.type === 'character' && cueNames(textOf(e)).includes(name)).length
  }

  async function detect() {
    if (!ai || !scene) return
    const id = scene.id
    const ctl = new AbortController()
    busy = ctl; error = ''
    try {
      const r = await ai.run('needs', {
        lang: session.lang, instruction: '', heading: scene.title, characters: session.info.cast.map((c) => c.name),
        elements: session.elements.slice(scene.from + 1, scene.to).map((e) => ({ type: e.type, text: textOf(e) })),
      }, ctl.signal)
      if (ctl.signal.aborted) return
      const m = session.meta(id)
      const merge = (a: string[], b: string[]) => [...a, ...b.filter((x) => !a.some((y) => y.toLowerCase() === x.toLowerCase()))]
      m.props = merge(m.props, r.props)
      m.extras = merge(m.extras, r.extras)
      m.silent = merge(m.silent, r.characters.filter((c) => !c.speaks).map((c) => c.name))
      session.refresh()
    } catch (e) { if (!(e instanceof AiError && e.cancelled)) error = (e as Error).message } finally { busy = null }
  }
</script>

{#if scene}
  <div class="needs">
    <header>
      <h2>Das braucht Szene {scene.number}</h2>
      {#if ai}<button class="btn" onclick={() => (busy ? busy.abort() : detect())}>{busy ? 'Abbrechen' : 'Aus Text erfassen'}</button>{/if}
    </header>
    {#if busy}<p class="quiet" role="status">Claude liest die Szene …</p>{/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}

    <section>
      <h3>Ort</h3>
      <p class="loc">{scene.heading.location || 'Noch kein Ort'}{scene.heading.sub ? `, ${scene.heading.sub}` : ''}</p>
    </section>
    <section>
      <h3>Personen</h3>
      <ul>
        {#each scene.speaking as n (n)}<li><span>{n}</span><span class="quiet">{cues(n)} {cues(n) === 1 ? 'Einsatz' : 'Einsätze'}</span></li>{/each}
        {#each scene.silent as n (n)}<li><span>{n}</span><span class="quiet">ohne Dialog</span></li>{/each}
        {#if !scene.speaking.length && !scene.silent.length}<li class="quiet">Noch niemand</li>{/if}
      </ul>
    </section>
    <EditList title="Komparsen" items={scene.extras} placeholder="Gruppe hinzufügen" onchange={(v) => set('extras', v)} />
    <EditList title="Requisiten" items={scene.props} placeholder="Requisite hinzufügen" onchange={(v) => set('props', v)} />
    <section>
      <h3>Storyboard</h3>
      <button class="board" onclick={onboard} aria-label="Storyboard dieser Szene öffnen">
        {#each shots.slice(0, 6) as s (s.id)}<span>{@html shotSvg(s, session.looks)}</span>{/each}
        {#if !shots.length}<span class="empty">Noch keine Bilder. Storyboard öffnen</span>{/if}
      </button>
    </section>
  </div>
{:else}
  <p class="quiet none">Sobald eine Szene steht, erscheinen hier Ort, Personen und Requisiten.</p>
{/if}

<style>
  .needs { display: grid; gap: 22px; padding: 18px 18px 40px; }
  header { display: grid; gap: 12px; justify-items: start; }
  h2 { font-size: 22px; }
  h3 { font-size: 15px; margin-bottom: 4px; }
  li { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 34px; border-bottom: 1px solid var(--rule); }
  .loc { text-transform: uppercase; }
  .none { padding: 24px 18px; }
  .board { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; width: 100%; }
  .board .empty { grid-column: 1 / -1; padding: 14px 0; text-decoration: underline; text-underline-offset: 3px; }
</style>
