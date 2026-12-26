<script lang="ts">
  import Topics from "#lib/topics.svelte"
  import Code from "#lib/code.svelte"
  import Editor from "#lib/editor.svelte"
  import Prose from "#lib/prose.svelte"
  import type { PageProps } from "./$types"

  let { data }: PageProps = $props()
</script>

<svelte:head>
  <title>{data.title} · Sumi</title>
  <meta name="description" content={data.summary} />
</svelte:head>

<Topics />
<h1>{data.title}</h1>
{#if data.intro}
  <p><Prose text={data.intro} /></p>
{/if}
<nav aria-label="In this guide">
  {#each data.sections as part (part.id)}<a href={"#" + part.id}>{part.title}</a>{/each}
</nav>
{#each data.sections as part (part.id)}
  <section aria-labelledby={part.id}>
    <h2 id={part.id}>{part.title}</h2>
    {#if part.lead}
      {#each part.lead as paragraph, i (i)}
        <p><Prose text={paragraph} /></p>
      {/each}
    {:else}
      <p><Prose text={part.text} /></p>
    {/if}
    {#if part.drawing}<Editor compact example={part.drawing} />{/if}
    {#if part.tokens}
      <pre><Code tokens={part.tokens} /></pre>
    {/if}
    {#if part.notes}
      {#each part.notes as note, i (i)}
        {#if typeof note === "string"}
          <p><Prose text={note} /></p>
        {:else}
          <dl>
            {#each note as [term, description] (term)}
              <dt><code>{term}</code></dt>
              <dd><Prose text={description} /></dd>
            {/each}
          </dl>
        {/if}
      {/each}
    {/if}
  </section>
{/each}

<style>
  p {
    max-inline-size: 74ch;
    line-height: 1.65;
    overflow-wrap: anywhere;
  }
  nav {
    display: flex;
    flex-wrap: wrap;
    gap: 0.7rem 1.5rem;
    font-weight: 600;
  }
  nav a {
    color: var(--accent);
  }
  h2 {
    scroll-margin-block-start: 5rem;
    margin-block-start: clamp(2rem, 5cqi, 4rem);
    padding-block-start: 1rem;
    border-block-start: 1px solid var(--divider);
  }
  pre {
    overflow: auto;
    font: 0.9rem/1.65 var(--font-mono);
    padding: 1rem;
    border-inline-start: 3px solid var(--accent);
    background: var(--soft);
  }
  dl {
    display: grid;
    gap: 0.35rem 1.5rem;
    align-items: baseline;
    overflow-wrap: anywhere;
    line-height: 1.5;
  }
  dt {
    font-weight: 600;
    margin-block-start: 0.75rem;
  }
  dd {
    max-inline-size: 60ch;
    margin: 0;
  }
  @container (width >= 48rem) {
    dl {
      grid-template-columns: minmax(16rem, 1fr) 2fr;
    }
  }
</style>
