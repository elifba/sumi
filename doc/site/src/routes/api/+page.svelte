<script lang="ts">
  import { context, summaries, reference } from "#lib/reference.ts"
  import { title } from "#lib/title.ts"
  import { Icon } from "@elifba/alef-ui"
  import Code from "#lib/code.svelte"
  import { highlight } from "#lib/highlight.ts"
  import Editor from "#lib/editor.svelte"
  import examples from "#lib/examples.json"
  import { onMount } from "svelte"
  const sorted = reference.toSorted((a, b) => a.name.localeCompare(b.name, "en"))
  const letters = Object.entries(Object.groupBy(sorted, (item) => item.name[0].toUpperCase()))
  const topics = Object.entries(summaries).map(([task, summary]) => ({
    task,
    summary,
    entries: sorted.filter((item) => item.task === task),
  }))
  let expanded = $state<Record<string, boolean>>({})
  let interactive = $state(false)
  onMount(() => {
    interactive = true
  })
</script>

<svelte:head>
  <title>API Reference · Sumi</title>
</svelte:head>
<h1>API Reference</h1>
<p>
  Try <a href="/docs/math/">Math</a> for angles and steps or <a href="/geometry/">Geometry</a> for curves and nodes. See
  <a href="/docs/">all guides</a> for worked examples.
</p>
<details>
  <summary>Example Inputs</summary>
  <pre><Code tokens={highlight(context)} /></pre>
</details>
<div class="topics" role="navigation" aria-label="API by Task">
  {#each topics as { task, summary, entries } (task)}
    <section>
      <div>
        <h2 id={task === "Math" ? "M" : task === "Geometry" ? "G" : undefined}>{task}</h2>
        {#if task === "Paths"}
          <p>
            Methods on a <a href="#G.path"><code>G.path</code></a> value. Edits return a new path.
          </p>
          <pre><Code tokens={highlight("const path = G.path({\n  x: 0, y: 0\n}).line({\n  x: 12, y: 0\n})")} /></pre>
        {:else}
          <p>{summary}</p>
        {/if}
      </div>
      <div class="links">
        {#each entries as { name } (name)}
          <a href={"#" + name}><code>{name}</code></a>
        {/each}
      </div>
    </section>
  {/each}
</div>
{#each letters as [letter, entries] (letter)}
  <div
    class="letters"
    id={"letter-" + letter.toLowerCase()}
    role="navigation"
    aria-label={"Alphabetical Index · " + letter}
  >
    {#each letters as [target] (target)}
      {@const href = "#letter-" + target.toLowerCase()}
      {#if target === letter}
        <h2>
          <a {href} aria-current="location"><span>{target}</span></a>
        </h2>
      {:else}
        <a {href}><span>{target}</span></a>
      {/if}
    {/each}
  </div>
  {#each entries as item (item.name)}
    {@const drawing = examples.find((entry) => entry.name === item.example)}
    <article id={item.name} aria-label={item.name}>
      <h3><a href={"#" + item.name}>{item.name}</a></h3>
      <pre><Code tokens={highlight(item.usage)} /></pre>
      <p>{item.description}</p>
      {#if drawing}
        {@const label = title(drawing.name) + " example"}
        {#if interactive}
          <button
            class="icon"
            aria-label={label}
            title={(expanded[item.name] ? "Hide " : "Show ") + label}
            aria-expanded={!!expanded[item.name]}
            aria-controls={"example-" + item.name}
            onclick={() => (expanded[item.name] = !expanded[item.name])}
          >
            <Icon name="chevron" />
          </button>
          <div class="example" id={"example-" + item.name} hidden={!expanded[item.name]}>
            {#if item.name in expanded}
              <Editor compact example={drawing} />
            {/if}
          </div>
        {:else}
          <a class="icon" href={"/examples/" + item.example + "/"} aria-label={label} title={label}>
            <Icon name="external" />
          </a>
        {/if}
      {/if}
    </article>
  {/each}
{/each}

<style>
  .letters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    margin-block: 1.5rem 0.5rem;
  }
  .letters h2 {
    margin: 0;
    font-size: 2rem;
  }
  .letters a {
    display: grid;
    place-items: center;
    min-inline-size: clamp(2rem, 5.8cqi, 2.75rem);
    min-block-size: 44px;
    color: var(--muted);
  }
  .letters a[aria-current] {
    color: var(--accent);
    font-weight: 800;
  }
  .letters span {
    pointer-events: none;
  }
  @media (prefers-reduced-motion: no-preference) {
    .letters span {
      transition:
        scale 150ms ease-out,
        color 150ms ease-out,
        text-shadow 150ms ease-out;
    }
  }
  .letters a:is(:hover, :focus-visible) span {
    color: var(--accent);
    scale: 1.65;
    text-shadow: 0 0 6px color-mix(in oklch, currentColor 48%, transparent);
  }
  .letters a[aria-current]:is(:hover, :focus-visible) span {
    scale: 1.15;
  }
  .topics {
    margin-block: 1.5rem 2rem;
    background: var(--surface);
    border: 1px solid var(--divider);
    border-radius: 0.6rem;
  }
  .topics section {
    display: grid;
    gap: 1rem 1.5rem;
    padding: 1rem;
  }
  .topics section + section {
    border-block-start: 1px solid var(--divider);
  }
  .topics h2 {
    margin: 0 0 0.35rem;
    font-size: 1.05rem;
  }
  .topics p {
    margin: 0;
    font-size: 0.9rem;
  }
  .topics pre {
    margin-block-start: 0.65rem;
    padding: 0.5rem 0.65rem;
    border-radius: 0.35rem;
    font-size: 0.8rem;
    line-height: 1.45;
  }
  .links {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 8rem), 1fr));
    gap: 0.65rem;
    align-content: start;
  }
  .links a {
    display: flex;
    align-items: center;
    min-block-size: 44px;
    padding: 0.35rem 0.55rem;
    border: 1px solid var(--divider);
    border-radius: 0.35rem;
    color: var(--muted);
    background: var(--soft);
  }
  .links a:is(:hover, :focus-visible, :active) {
    border-color: var(--accent);
    color: var(--accent);
    background: var(--tint);
  }
  summary {
    cursor: pointer;
  }
  .links a,
  h3 {
    overflow-wrap: anywhere;
  }
  pre {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font: 0.875rem/var(--line) var(--font-mono);
    background: var(--soft);
    padding: var(--pad);
  }
  article,
  details {
    --line: 1.4rem;
    --pad: 0.8rem;
    --first: calc(2 * var(--pad) + var(--line));
  }
  article {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: start;
    gap: 0.4rem var(--gap);
    border-block-start: 1px solid var(--border);
    padding-block: var(--gutter);
    scroll-margin-block: var(--gap);
  }
  article .icon {
    grid-area: 2/-2;
    block-size: var(--first);
  }
  .icon[aria-expanded="true"] {
    color: var(--accent);
    rotate: 180deg;
  }
  .example {
    grid-column: 1/-1;
    min-inline-size: 0;
  }
  article p,
  h3 {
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
    margin: 0;
  }
  @container (width>=44rem) {
    .topics section {
      grid-template-columns: minmax(12rem, 0.3fr) minmax(0, 1fr);
    }
    h3 {
      grid-column: 1;
      line-height: var(--first);
    }
    article .icon {
      grid-row: 1;
    }
    article p {
      grid-column: 2;
    }
    article {
      grid-template-columns: 11rem minmax(0, 1fr) auto;
    }
  }
</style>
