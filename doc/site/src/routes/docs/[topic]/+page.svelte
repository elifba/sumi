<script lang="ts">
  import Code from "#lib/code.svelte"
  import Editor from "#lib/editor.svelte"
  import Prose from "#lib/prose.svelte"
  import Topics from "#lib/topics.svelte"
  import { title } from "#lib/title.ts"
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
  <p class="lead"><Prose text={data.intro} /></p>
{:else}
  <p class="lead">{data.summary}</p>
{/if}
{#if data.resources}
  <ul>
    {#each data.resources as resource (resource.href)}
      <li>
        <a href={resource.href} download={/\.(gz|svgx)$/.test(resource.href) ? "" : undefined}>{resource.name}</a> ·
        {resource.text}
      </li>
    {/each}
  </ul>
{/if}
{#if data.name === "geometry"}
  <nav aria-label="In this guide">
    {#each data.sections as part (part.id)}<a href={"#" + part.id}>{part.title}</a>{/each}
  </nav>
{/if}
{#each data.sections as part (data.name + part.id)}
  <section aria-labelledby={part.id}>
    <h2 id={part.id}>{part.title}</h2>
    {#if part.lead}
      {#each part.lead as paragraph, i (i)}
        <p class="lead"><Prose text={paragraph} /></p>
      {/each}
    {:else if part.text}
      <p class="lead"><Prose text={part.text} /></p>
    {/if}
    {#if part.drawing && part.lead}
      <Editor compact example={part.drawing} />
    {/if}
    {#if part.code}
      <pre>{#if part.tokens}<Code tokens={part.tokens} />{:else}<code>{part.code}</code>{/if}</pre>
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
    {#if part.drawing && !part.lead}
      <p><a href={"/examples/" + part.drawing.name + "/"}>Open {title(part.drawing.name)}</a></p>
      <Editor compact example={part.drawing} />
    {/if}
  </section>
{/each}

<style>
  p,
  li {
    line-height: 1.65;
    max-inline-size: 74ch;
    overflow-wrap: anywhere;
  }
  .lead {
    max-inline-size: none;
  }
  li + li {
    margin-block-start: 0.65rem;
  }
  nav {
    display: block flex;
    flex-wrap: wrap;
    gap: 0 1.25rem;
    font-weight: 600;

    a {
      display: inline flex;
      align-items: center;
      min-block-size: 44px;
      color: var(--accent);

      &:active {
        color: var(--ink);
      }
    }
  }
  h2 {
    scroll-margin-block-start: 5rem;
    margin-block-start: clamp(2rem, 5cqi, 4rem);
    padding-block-start: 1.25rem;
    border-block-start: 1px solid var(--divider);
  }
  pre {
    max-inline-size: 100%;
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
