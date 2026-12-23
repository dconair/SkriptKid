<script lang="ts">
  import Icon from './Icon.svelte'
  let { title, items, placeholder, onchange }: { title: string; items: string[]; placeholder: string; onchange: (v: string[]) => void } = $props()
  let draft = $state('')
  const id = $props.id()
  function add(e: SubmitEvent) {
    e.preventDefault()
    const fresh = draft.split(',').map((s) => s.trim()).filter((s) => s && !items.some((i) => i.toLowerCase() === s.toLowerCase()))
    if (fresh.length) onchange([...items, ...fresh])
    draft = ''
  }
</script>

<section>
  <h3 id="{id}-t">{title}</h3>
  <ul>
    {#each items as item (item)}
      <li><span>{item}</span><button class="icon" aria-label="{item} entfernen" onclick={() => onchange(items.filter((i) => i !== item))}><Icon name="close" size={16} /></button></li>
    {/each}
  </ul>
  <form onsubmit={add}><input bind:value={draft} {placeholder} aria-labelledby="{id}-t" enterkeyhint="done" onblur={(e) => { if (draft.trim()) e.currentTarget.form?.requestSubmit() }} /></form>
</section>

<style>
  h3 { font-size: 15px; margin-bottom: 4px; }
  li { display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--rule); min-height: 34px; }
  li .icon { width: 30px; height: 30px; min-height: 0; color: var(--muted); }
  form { margin-top: 6px; }
</style>
