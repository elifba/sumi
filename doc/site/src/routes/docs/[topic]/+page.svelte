<script lang="ts">
  import Code from "#lib/code.svelte"
  import Editor from "#lib/editor.svelte"
  import Topics from "#lib/topics.svelte"
  import { highlight, json } from "#lib/highlight.ts"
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
<p>{data.summary}</p>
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
{#each data.sections as part (data.name + part.title)}
  <section aria-labelledby={part.id}>
    <h2 id={part.id}>{part.title}</h2>
    <p>{part.text}</p>
    {#if part.code}
      <pre>{#if part.language === "sh"}<code>{part.code}</code>{:else}<Code
            tokens={highlight(part.code, part.language === "json" ? json : undefined)}
          />{/if}</pre>
    {/if}
    {#if part.drawing}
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
  li + li {
    margin-block-start: 0.65rem;
  }
  h2 {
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
</style>
