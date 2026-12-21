<script lang="ts">
  import { groups, reference } from "#lib/reference.ts"
  import { title } from "#lib/title.ts"
  import Icon from "#lib/icon.svelte"
  import Code from "#lib/code.svelte"
  import { page } from "$app/state"
  let query = $derived(typeof window !== "undefined" ? (page.url.searchParams.get("q") ?? "") : "")
  let group = $state("")
  let alphabetical = $state(false)
  let results = $derived.by(() => {
    const term = query.trim().toLowerCase()
    const matches = reference.filter(
      (item) =>
        (!group || item.task === group) &&
        [item.name, item.usage, item.description, item.example].some((text) => text.toLowerCase().includes(term)),
    )
    return alphabetical ? matches.toSorted((a, b) => a.name.localeCompare(b.name, "en")) : matches
  })
</script>

<svelte:head><title>DSL reference · Sumi</title></svelte:head>
<h1>DSL reference</h1>
<p>SVGX makes the Prelude available without imports. Use ordinary SVG elements alongside these names.</p>
<div class="filters">
  <label>Search the DSL<input type="search" placeholder="Tile.X, angle, paper…" bind:value={query} /></label>
  <label>
    Task<select bind:value={group}>
      <option value="">All tasks</option>
      {#each Object.keys(groups) as task (task)}<option>{task}</option>{/each}
    </select>
  </label>
  <button aria-pressed={alphabetical} onclick={() => (alphabetical = !alphabetical)}>A–Z</button>
</div>
<p role="status">{results.length} {results.length === 1 ? "entry" : "entries"}</p>
{#each results as item, i (item.name)}
  {#if !alphabetical && item.task !== results[i - 1]?.task}<h2>{item.task}</h2>{/if}
  <article id={item.name}>
    <h3><a href={"#" + item.name}>{item.name}</a></h3>
    <div>
      <pre><Code source={item.usage} /></pre>
      <p>{item.description}</p>
    </div>
    <a
      class="icon"
      href={"/examples/" + item.example + "/"}
      aria-label={"Open " + title(item.example)}
      title={"Open " + title(item.example)}
    >
      <Icon name="open" />
    </a>
  </article>
{:else}
  <button
    onclick={() => {
      group = ""
      query = ""
    }}
  >
    Clear filters
  </button>
{/each}

<style>
  pre {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font: 0.875rem/1.6 var(--font-mono);
    border-inline-start: 3px solid var(--accent);
    background: var(--soft);
    padding: 0.8rem;
  }
  .filters {
    align-items: end;
  }
  label {
    min-inline-size: min(100%, 13rem);
  }
  select {
    display: block;
    inline-size: 100%;
    margin-block-start: 0.4rem;
  }
  button[aria-pressed="true"] {
    color: var(--on-accent);
    background: var(--accent);
  }
  article {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--gap);
    border-block-start: 1px solid var(--border);
    padding-block: var(--gutter);
    scroll-margin-block: var(--gap);
  }
  article .icon {
    grid-area: 1/-2;
  }
  article div {
    grid-column: 1/-1;
  }
  article:target {
    background: var(--soft);
  }
  h3 {
    margin: 0;
    font: 600 1rem var(--font-mono);
  }
  h3 a {
    text-decoration: none;
  }
  article p {
    margin-block: 0.4rem 0;
  }
  @container (width>=44rem) {
    article div {
      grid-column: 2;
    }
    article {
      grid-template-columns: 9rem minmax(0, 1fr) auto;
    }
  }
</style>
