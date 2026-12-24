<script lang="ts">
  import Code from "#lib/code.svelte"
  import Editor from "#lib/editor.svelte"
  import Topics from "#lib/topics.svelte"
  import { highlight } from "#lib/highlight.ts"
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
{#if data.name === "agents"}
  <ul>
    <li>
      <a href="/skills/sumi.tar.gz" download>Download the Sumi skill</a>. Extract the complete <code>sumi/</code>
      folder into your agent’s skills directory. Keep <code>references/</code> and <code>examples/</code> beside
      <a href="/skills/sumi/SKILL.md">SKILL.md</a>. The package includes the same folder under
      <code>skills/sumi/</code>.
    </li>
    <li><a href="/llms.txt">llms.txt</a> · Find a guide or an example by task.</li>
    <li><a href="/llms-full.txt">llms-full.txt</a> · Read the guides, API and example sources offline.</li>
  </ul>
{:else if data.name === "draw"}
  <p>
    Run the editor below without installing anything. For local work, use Node 26 or later and the <a
      href="https://github.com/roktas/sumi"
    >
      Sumi package
    </a>. It supplies <code>svgx</code> and <code>sumi</code>.
  </p>
{:else if data.name === "inspect"}
  <p><a href="/examples/bezier.svgx" download>Download bezier.svgx</a></p>
{/if}
{#each data.sections as part (data.name + part.title)}
  <section aria-labelledby={part.id}>
    <h2 id={part.id}>{part.title}</h2>
    <p>{part.text}</p>
    {#if part.code}
      <pre>{#if part.language === "sh"}<code>{part.code}</code>{:else}<Code tokens={highlight(part.code)} />{/if}</pre>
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
