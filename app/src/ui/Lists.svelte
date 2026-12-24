<script lang="ts">
  import { formatEighths } from '../core/layout'
  import { HAIR, shotSvg, type Hair, type Look } from '../core/sketch'
  import type { Shot } from '../core/types'
  import { VOICES } from '../core/voices'
  import type { SpeechProvider } from '../platform/speech'
  import type { Session } from '../state/session.svelte'
  import { reveal } from './motion'

  let { session, speech, onpick }: { session: Session; speech: SpeechProvider | null; onpick: (index: number) => void } = $props()
  const b = $derived(session.info)
  const HAIR_LABEL: Record<Hair, string> = { kurz: 'Kurze Haare', lang: 'Lange Haare', dutt: 'Dutt', locken: 'Locken', kranz: 'Haarkranz', muetze: 'Mütze', bart: 'Bart' }
  const TONE = ['Weiß', 'Hellgrau', 'Mittelgrau', 'Dunkel']
  const portrait = (name: string): Shot => ({ id: name, size: 'gross', angle: 'normal', move: 'fest', figures: [{ name, x: 0.5, facing: 'kamera', pose: 'steht' }], set: [], exterior: true, night: false, caption: '', covers: [], strokes: [] })
  const set = (name: string, p: Partial<Look>) => { session.cast[name] = { ...session.cast[name], ...session.look(name), ...p }; session.touch() }
  /** Neues Aussehen heißt neues Figurenbild, sonst zeichnet die KI weiter die alte Person. */
  const about = (name: string, v: string) => { session.cast[name] = { ...session.cast[name], about: v.trim() || undefined, face: undefined }; session.touch() }
  function voice(name: string, id: string) {
    session.cast[name] = { ...session.cast[name], voice: id || undefined }
    session.touch()
    if (!id || !speech) return
    speech.unlock()
    void speech.speak([{ text: session.lang === 'de' ? `Ich bin ${name[0]}${name.slice(1).toLowerCase()}. So klinge ich.` : `I'm ${name[0]}${name.slice(1).toLowerCase()}. This is how I sound.`, voice: id, gapMs: 0 }], session.lang, () => {}, () => {}).catch(() => {})
  }
  const place = (p: string) => ({ INT: 'Innen', EXT: 'Außen', 'INT/EXT': 'Beides' })[p] ?? p
</script>

<div class="wrap">
  <h1>Auszüge</h1>
  {#if !b.scenes.length}
    <p>Schreib eine Szene, dann entstehen hier die Listen für den Dreh von selbst.</p>
  {:else}
    <section>
      <h2>Wer ist in welcher Szene</h2>
      <div class="scroll">
        <table class="matrix" {@attach reveal({ children: 'tbody tr' })}>
          <thead><tr><th scope="col"><span class="sr">Figur</span></th>
            {#each b.scenes as s, i (s.id)}<th scope="col" class={s.tone}><button onclick={() => onpick(i)} aria-label="Szene {s.number}: {s.title}">{s.number}</button></th>{/each}
            <th scope="col" class="num">Wörter</th></tr></thead>
          <tbody>
            {#each b.cast as c (c.name)}
              <tr><th scope="row">{c.name}</th>
                {#each b.scenes as s (s.id)}<td>{#if s.speaking.includes(c.name)}<i class="full"><span class="sr">spricht</span></i>{:else if s.silent.includes(c.name)}<i><span class="sr">ohne Dialog</span></i>{/if}</td>{/each}
                <td class="num">{c.words}</td></tr>
            {/each}
          </tbody>
        </table>
      </div>
      <p class="quiet key"><i class="full"></i> spricht <i></i> im Bild ohne Dialog</p>
    </section>

    {#if b.cast.length}
      <section>
        <h2>So sehen und klingen sie</h2>
        <ul class="people">
          {#each b.cast as c (c.name)}
            {const look = $derived(session.look(c.name))}
            <li><div class="face">{#if session.cast[c.name]?.face}<img src={session.cast[c.name]!.face} alt="" />{:else}{@html shotSvg(portrait(c.name), { [c.name]: look })}{/if}</div>
              <b>{c.name}</b>
              {#if !session.cast[c.name]?.face}
              <select aria-label="Haare von {c.name}" value={look.hair} onchange={(e) => set(c.name, { hair: e.currentTarget.value as Hair })}>{#each HAIR as h (h)}<option value={h}>{HAIR_LABEL[h]}</option>{/each}</select>
              <select aria-label="Kleidung von {c.name}" value={String(look.tone)} onchange={(e) => set(c.name, { tone: Number(e.currentTarget.value) as Look['tone'] })}>{#each TONE as t, i (t)}<option value={String(i)}>{t}</option>{/each}</select>
              {/if}
              <textarea rows="3" aria-label="Aussehen von {c.name}" placeholder="Alter, Haare, Kleidung" value={session.cast[c.name]?.about ?? ''} onchange={(e) => about(c.name, e.currentTarget.value)}></textarea>
              {#if speech}<select aria-label="Stimme von {c.name}" value={session.cast[c.name]?.voice ?? ''} onchange={(e) => voice(c.name, e.currentTarget.value)}><option value="">Stimme automatisch</option>{#each VOICES as v (v.id)}<option value={v.id}>{v.label}</option>{/each}</select>{/if}</li>
          {/each}
        </ul>
      </section>
    {/if}

    <section>
      <h2>Orte</h2>
      <div class="scroll"><table>
        <thead><tr><th scope="col">Ort</th><th scope="col">Lage</th><th scope="col">Tageszeit</th><th scope="col">Szenen</th><th scope="col" class="num">Seiten</th></tr></thead>
        <tbody>{#each b.locations as l (l.name)}<tr><th scope="row">{l.name}{#if l.subs.length}<span class="quiet">{l.subs.join(', ')}</span>{/if}</th><td>{l.places.map(place).join(', ')}</td><td>{l.times.map((t) => t[0] + t.slice(1).toLowerCase()).join(', ')}</td><td>{l.scenes.join(', ')}</td><td class="num"><span class="eighths">{formatEighths(l.eighths)}</span></td></tr>{/each}</tbody>
      </table></div>
    </section>

    <div class="pair">
      {#each [{ t: 'Requisiten', list: b.props, none: 'Noch keine. Trag sie neben dem Skript ein oder lass sie aus dem Text erfassen.' }, { t: 'Komparsen', list: b.extras, none: 'Noch keine.' }] as g (g.t)}
        <section><h2>{g.t}</h2>
          {#if g.list.length}<table><thead class="sr"><tr><th scope="col">{g.t}</th><th scope="col">Szenen</th></tr></thead><tbody>{#each g.list as p (p.name)}<tr><th scope="row">{p.name}</th><td class="num">Szene {p.scenes.join(', ')}</td></tr>{/each}</tbody></table>
          {:else}<p class="quiet">{g.none}</p>{/if}
        </section>
      {/each}
    </div>
  {/if}
</div>

<style>
  .wrap { height: 100%; overflow-y: auto; padding: 26px 28px 80px; background: var(--panel); }
  h1 { font-size: 34px; margin-bottom: 24px; }
  h2 { font-size: 20px; margin-bottom: 12px; }
  section { margin-bottom: 44px; max-width: 1000px; }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: 9px 14px 9px 0; border-bottom: 1px solid var(--rule); vertical-align: baseline; font-weight: 400; }
  thead th { font-size: 13px; font-weight: 500; color: var(--muted); white-space: nowrap; }
  tbody th { font-weight: 700; }
  th .quiet { display: block; font-weight: 400; }
  .num { text-align: right; padding-right: 0; white-space: nowrap; }
  .matrix { width: auto; border-collapse: separate; border-spacing: 3px; }
  .matrix th, .matrix td { padding: 0; border: 0; height: 40px; vertical-align: middle; }
  .matrix tbody th { padding-right: 18px; white-space: nowrap; position: sticky; left: 0; background: var(--panel); }
  .matrix td { width: 48px; min-width: 48px; background: var(--raised); text-align: center; }
  .matrix td.num, .matrix th.num { background: none; min-width: 74px; text-align: right; }
  .matrix thead button { width: 48px; height: 40px; text-align: center; font-weight: 700; font-size: 16px; color: var(--card-ink); }
  .innen-tag { background: var(--innen-tag); }
  .aussen-tag { background: var(--aussen-tag); }
  .innen-nacht { background: var(--innen-nacht); }
  .aussen-nacht { background: var(--aussen-nacht); }
  i { display: inline-block; width: 16px; height: 16px; border: 2.5px solid var(--ink); vertical-align: -3px; }
  i.full { background: var(--ink); }
  .key { margin-top: 10px; display: flex; gap: 8px; align-items: center; }
  .key i:nth-of-type(2) { margin-left: 14px; }
  .people { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 18px; }
  .people li { display: grid; gap: 6px; }
  .face { background: #fff; aspect-ratio: 16 / 10; overflow: hidden; }
  .face :global(svg) { width: 100%; height: 100%; }
  .people textarea { field-sizing: content; min-height: 5.2em; resize: none; }
  .face img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 12%; }
  .pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: 0 48px; max-width: 1000px; }
  @media (max-width: 760px) { .wrap { padding: 18px 14px 80px; } h1 { font-size: 28px; } }
</style>
