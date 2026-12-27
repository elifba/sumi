<script lang="ts">
  import { title } from "#lib/title.ts"
  import { Icon } from "@elifba/alef-ui"
  import Code from "#lib/code.svelte"
  import { onMount } from "svelte"
  import type { PageProps } from "./$types"

  type Example = (typeof import("#lib/examples.json"))[number]
  type EditorComponent = (typeof import("#lib/editor.svelte"))["default"]

  let { data }: PageProps = $props()
  let expanded = $state<Record<string, boolean>>({})
  let interactive = $state(false)
  let loadedExamples = $state.raw<Example[] | null>(null)
  let Editor = $state.raw<EditorComponent | null>(null)
  let pending: Promise<void> | undefined

  onMount(() => {
    interactive = true
  })

  function ensurePlayground() {
    pending ??= Promise.all([import("#lib/examples.json"), import("#lib/editor.svelte")])
      .then(([examplesMod, editorMod]) => {
        loadedExamples = examplesMod.default
        Editor = editorMod.default
      })
      .catch((error) => {
        pending = undefined
        throw error
      })
    return pending
  }

  function toggle(name: string) {
    const next = !expanded[name]
    expanded[name] = next
    if (next) void ensurePlayground()
  }

  function findExample(name: string | undefined): Example | undefined {
    if (!name || !loadedExamples) return undefined
    return loadedExamples.find((entry) => entry.name === name)
  }
</script>

<svelte:head>
  <title>API Reference · Sumi</title>
  <meta
    name="description"
    content="Look up Sumi Prelude, Math, Geometry, Path, Scene, Core, Derender, Audit, Export, DOM, Extensions and Wire APIs with live examples."
  />
</svelte:head>
<h1>API Reference</h1>
<p>
  Try <a href="/docs/math/">Math</a> for angles and steps or <a href="/docs/geometry/">Geometry</a> for curves and
  nodes. See <a href="/docs/">all guides</a> for worked examples.
</p>
<details>
  <summary>Example Inputs <Icon name="chevron" /></summary>
  <pre><Code tokens={data.contextTokens} /></pre>
</details>
<div class="topics" role="navigation" aria-label="API by Task">
  {#each data.topics as { task, summary, tokens, entries } (task)}
    <section>
      <div>
        <h2 id={task === "Math" ? "M" : task === "Geometry" ? "G" : undefined}>{task}</h2>
        {#if task === "Paths"}
          <p>
            Methods and getters on a <a href="#G.path"><code>G.path</code></a> value. {summary}
          </p>
        {:else}
          <p>{summary}</p>
        {/if}
        {#if tokens}
          <pre><Code {tokens} /></pre>
        {/if}
      </div>
      <div class="links">
        {#each entries as name (name)}
          <a href={"#" + name}><code>{name}</code></a>
        {/each}
      </div>
    </section>
  {/each}
</div>
<nav class="letters" aria-label="Alphabetical Index">
  {#each data.letters as [letter] (letter)}
    <a href={"#letter-" + letter.toLowerCase()}><span>{letter}</span></a>
  {/each}
</nav>
{#each data.letters as [letter, entries] (letter)}
  <h2 class="letter" id={"letter-" + letter.toLowerCase()}>{letter}</h2>
  {#each entries as item (item.name)}
    <article id={item.name} aria-label={item.name}>
      <h3><a href={"#" + item.name}>{item.name}</a></h3>
      <pre><Code tokens={item.tokens} /></pre>
      <p>{item.description}</p>
      {#if item.example}
        {@const label = title(item.example) + " example"}
        {#if interactive}
          <button
            class="icon"
            aria-label={label}
            title={(expanded[item.name] ? "Hide " : "Show ") + label}
            aria-expanded={!!expanded[item.name]}
            aria-controls={"example-" + item.name}
            onclick={() => toggle(item.name)}
          >
            <Icon name="chevron" />
          </button>
          <div class="example" id={"example-" + item.name} hidden={!expanded[item.name]}>
            {#if item.name in expanded}
              {@const drawing = findExample(item.example)}
              {#if Editor && drawing}
                <Editor compact example={drawing} />
              {/if}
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
    position: sticky;
    inset-block-start: 3.75rem;
    z-index: 3;
    display: block flex;
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    align-items: center;
    padding-block: 0.25rem;
    background: var(--surface);
    border-block: 1px solid var(--divider);
  }
  .letters a {
    flex: none;
    display: block grid;
    place-items: center;
    min-inline-size: 44px;
    min-block-size: 44px;
    color: var(--muted);
    font-weight: 600;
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
  @media (hover: hover) and (pointer: fine) {
    .letters a:hover span {
      color: var(--accent);
      scale: 1.45;
      text-shadow: 0 0 6px color-mix(in oklch, currentColor 48%, transparent);
    }
  }
  .letters a:focus-visible span {
    color: var(--accent);
    scale: 1.45;
    text-shadow: 0 0 6px color-mix(in oklch, currentColor 48%, transparent);
  }
  h2.letter {
    margin-block: 1.75rem 0.5rem;
    font-size: 1.75rem;
    color: var(--accent);
    scroll-margin-block-start: 8rem;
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
    font: 0.8rem/1.45 var(--font-mono);
  }
  .links {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 10.5rem), 1fr));
    gap: 0.55rem;
    align-content: start;
  }
  .links a {
    display: flex;
    align-items: center;
    min-block-size: 44px;
    padding-block: 0.35rem;
    padding-inline: clamp(0.25rem, (100% - 10rem) / 2, 0.6rem);
    border: 1px solid var(--divider);
    border-radius: 0.35rem;
    color: var(--muted);
    background: var(--soft);
  }
  .links code {
    font: 0.85rem/1.4 var(--font-mono);
    white-space: nowrap;
  }
  @media (hover: hover) and (pointer: fine) {
    .links a:hover {
      border-color: var(--accent);
      color: var(--accent);
      background: var(--tint);
    }
  }
  .links a:is(:focus-visible, :active) {
    border-color: var(--accent);
    color: var(--accent);
    background: var(--tint);
  }
  details > summary {
    display: inline flex;
    align-items: center;
    gap: 0.45rem;
    min-block-size: 44px;
    font-weight: 600;
    color: var(--muted);
    cursor: pointer;
    user-select: none;
    list-style: none;

    &::-webkit-details-marker {
      display: none;
    }

    & > :global(svg) {
      flex: none;
      block-size: 1.75cap;
      inline-size: auto;

      @media (prefers-reduced-motion: no-preference) {
        transition: rotate 160ms var(--ease-out, ease-out);
      }
    }

    @media (hover: hover) and (pointer: fine) {
      &:hover {
        color: var(--ink);
      }
    }

    &:active {
      color: var(--ink);
    }
  }
  details[open] > summary {
    color: var(--ink);

    & > :global(svg) {
      rotate: 180deg;
    }
  }
  h3 {
    overflow-wrap: anywhere;
  }
  pre {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font: 0.875rem/var(--line, 1.45) var(--font-mono);
    background: var(--soft);
    padding: var(--pad, 0.8rem);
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
    scroll-margin-block-start: 8rem;
  }
  article .icon {
    grid-area: 2/-2;
    block-size: var(--first);

    @media (prefers-reduced-motion: no-preference) {
      transition: rotate 160ms var(--ease-out, ease-out);
    }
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
      grid-template-columns: minmax(14rem, 0.34fr) minmax(0, 1fr);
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
      grid-template-columns: 13.5rem minmax(0, 1fr) auto;
    }
  }
</style>
