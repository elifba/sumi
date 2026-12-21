<script lang="ts">
  import { Hero } from "@roktas/alef-ui"
  import Gallery from "#lib/gallery.svelte"
  import Code from "#lib/code.svelte"
  import source from "#lib/rosette.svgx?raw"
  import Logo, { getLogo } from "#lib/logo.svelte"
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
    headline="Create SVG drawings with TypeScript."
    summary="Write SVG elements directly in SVGX. Use geometry helpers and parameters to vary a drawing."
  >
    {#snippet actions()}
      <a class="button" href="/examples/dots/">Get started</a>
      <a class="button secondary" href="/dsl/">DSL reference</a>
    {/snippet}
    {#snippet artwork()}<Logo /><button class="replay" aria-label="Replay logo animation" onclick={logo.restart}
      ></button>{/snippet}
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
      <span class="sample"><Code {source} /></span>
    </button>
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
      <h2>Parametric drawings</h2>
      <p>
        Change the spacing in <a href="/examples/dots/">Dots</a> or the pen angle in
        <a href="/examples/copperplate/">Copperplate</a>. Run the drawing in your browser and download the SVG.
      </p>
    </section>
    <section>
      <h2>Reusable components</h2>
      <p>
        Define a <a href="/examples/logo/">logo</a> once. Import it in another SVGX file and
        <a href="/examples/logos/">repeat it in a grid</a> with a different opacity at each position.
      </p>
    </section>
    <section>
      <h2>Geometry and layout</h2>
      <p>
        Measure <a href="/examples/arc/">curves</a>, mark intervals on a <a href="/examples/ruler/">ruler</a> or
        <a href="/examples/hatch/">hatch a shape</a> with parallel lines.
      </p>
    </section>
  </div>
</div>
<Gallery />
