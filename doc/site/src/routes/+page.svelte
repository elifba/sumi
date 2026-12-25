<script lang="ts">
  import { Hero, Overlay } from "@elifba/alef-ui"
  import topics from "#lib/topics.json"
  import Gallery from "#lib/gallery.svelte"
  import Code from "#lib/code.svelte"
  import { listing } from "#lib/listing.ts"
  import { getLogo } from "#lib/logo.svelte"
  const logo = getLogo()
</script>

<svelte:head>
  <title>Sumi · Parametric SVG with TypeScript</title>
  <meta
    name="description"
    content="Write SVG in TypeScript. Edit SVGX examples, change drawing parameters and download the result in your browser."
  />
</svelte:head>
<div class="intro">
  <Hero
    replay={logo.replay}
    product="Sumi"
    headline="Create SVG Drawings with TypeScript."
    summary="Write SVG elements directly in SVGX. Use geometry helpers and parameters to vary a drawing."
  >
    {#snippet actions()}
      <a class="button" href="/docs/draw/">Get Started</a>
      <a class="button secondary" href="/docs/">Guides</a>
    {/snippet}
    {#snippet artwork()}
      <Overlay label="Pause rosette animation">
        {#snippet artwork()}<span class="rosette" aria-hidden="true"></span>{/snippet}
        {#snippet source()}
          <span class="sample"><Code tokens={listing("rosette")} /></span>
        {/snippet}
      </Overlay>
    {/snippet}
  </Hero>
  <div class="features">
    {#each topics as topic (topic.href)}
      <section>
        <h2><a href={topic.href}>{topic.title}</a></h2>
        <p>{topic.summary}</p>
      </section>
    {/each}
    <section>
      <h2><a href="/api/">API Reference</a></h2>
      <p>Find a function by name and try it in an editable example.</p>
    </section>
  </div>
</div>
<Gallery />
