<script lang="ts">
  import { Hero } from "@roktas/alef-ui"
  import Gallery from "#lib/gallery.svelte"
  import Code from "#lib/code.svelte"
  import { listing } from "#lib/listing.ts"
  import { getLogo } from "#lib/logo.svelte"
  import { prefersReducedMotion } from "svelte/motion"
  const logo = getLogo()
  let paused = $state(false)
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
      <a class="button" href="/examples/dots/">Get Started</a>
      <a class="button secondary" href="/dsl/">DSL Catalog</a>
    {/snippet}
    {#snippet artwork()}
      <button
        class="overlay"
        aria-label="Pause rosette animation"
        aria-pressed={paused && !prefersReducedMotion.current}
        disabled={prefersReducedMotion.current}
        title="Click to pause or resume. Double-click to reset."
        onclick={(event) => {
          if (event.detail < 2) paused = !paused
        }}
        ondblclick={(event) => {
          paused = true
          for (const effect of event.currentTarget.getAnimations({ subtree: true })) effect.currentTime = 0
        }}
      >
        <span class="rosette" aria-hidden="true"></span>
        <span class="sample"><Code tokens={listing("rosette")} /></span>
      </button>
    {/snippet}
  </Hero>
  <div class="features">
    <section>
      <h2>SVG in TypeScript</h2>
      <p>
        Use familiar elements like <code>&lt;circle&gt;</code> and <code>&lt;path&gt;</code>. In the
        <a href="/examples/rosette/">rosette</a> above, one ellipse turns twelve times around the center.
      </p>
    </section>
    <section>
      <h2>Parametric Drawings</h2>
      <p>
        Change the spacing in <a href="/examples/dots/">Dots</a> or the slant of the guides in
        <a href="/examples/copperplate/">Copperplate</a>. Run the drawing in your browser and download the SVG.
      </p>
    </section>
    <section>
      <h2>Reusable Components</h2>
      <p>
        Define a <a href="/examples/logo/">logo</a> once. In <a href="/examples/logos/">Logos</a>, its height sets the
        grid spacing. Copies on the same diagonal share an opacity.
      </p>
    </section>
    <section>
      <h2>Geometry and Layout</h2>
      <p>
        Try <a href="/geometry/">Math and Geometry</a> to build a dial and edit a Bézier curve. Measure a slanted
        <a href="/examples/arch/">arch</a> and <a href="/examples/arches/">repeat it in rows</a>. Change the available
        height to see how many complete rows fit.
      </p>
    </section>
  </div>
</div>
<Gallery />
