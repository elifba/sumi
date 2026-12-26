<script lang="ts">
  import topics from "#lib/topics.json"
</script>

<svelte:head>
  <title>Docs · Sumi</title>
  <meta
    name="description"
    content="Guides for drawing, layout, math, geometry, variants, inspection and agent workflows in Sumi."
  />
</svelte:head>
<h1>Docs</h1>
<p>
  Start with <a href="/docs/drawing/">a circle</a> or open a drawing in <a href="/examples/">Examples</a>. Run it in the
  browser and download the SVG.
</p>
<div class="guides">
  {#each topics as topic (topic.href)}
    <section>
      <h2><a href={topic.href}>{topic.title}</a></h2>
      <p>{topic.summary}</p>
      <ul>
        {#each topic.sections as part (part.href)}
          <li><a href={part.href}>{part.title}</a></li>
        {/each}
      </ul>
    </section>
  {/each}
  <section>
    <h2><a href="/api/">API Reference</a></h2>
    <p>Look up a name from the SVGX Prelude or try the example beside it.</p>
    <ul>
      <li><a href="/api/#Tile.X">Tile.X</a></li>
      <li><a href="/api/#M.lerpAngle">M.lerpAngle</a></li>
      <li><a href="/api/#G.path">G.path</a></li>
      <li><a href="/api/#Scene">Scene</a></li>
    </ul>
  </section>
</div>

<style>
  .guides {
    display: grid;
    gap: 1.5rem 2rem;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr));
    margin-block-start: 2rem;
  }
  section {
    border-block-start: 1px solid var(--divider);
  }
  h2 {
    margin-block: 0.9rem 0.45rem;
  }
  p {
    line-height: 1.6;
    max-inline-size: 70ch;
  }
  ul {
    padding: 0;
    list-style: none;
  }
  li a {
    display: inline-flex;
    align-items: center;
    min-block-size: 2rem;
  }
  a:active {
    color: var(--ink);
  }
</style>
