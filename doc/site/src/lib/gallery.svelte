<script lang="ts">
  import Card from "./card.svelte"
  import names from "./names.json"
  import { title } from "./title"
  import { page } from "$app/state"
  const first = ["pokey", "dots", "orb", "heart"]
  const all = [...first, ...names.filter((name) => !first.includes(name))]
</script>

<section class="showcase" id="examples" aria-labelledby="heading">
  <aside>
    <div class="contents">
      <a href="/examples/dots/">Get Started</a>
      <details open>
        <summary>Examples</summary>
        {#each all as name (name)}
          <a href={"#" + name} aria-current={page.url.hash === "#" + name ? "location" : undefined}>{title(name)}</a>
        {/each}
      </details>
      <a href="/dsl/">DSL</a>
    </div>
  </aside>
  <div>
    {#if page.url.pathname === "/"}<h2 id="heading">Examples</h2>{:else}<h1 id="heading">Examples</h1>{/if}
    <p>Open a drawing to edit it. Select SVGX for the source or SVG for the output.</p>
    <details class="index">
      <summary>Explore Examples</summary>
      {#each all as name (name)}
        <a href={"#" + name}>{title(name)}</a>
      {/each}
    </details>
    <div class="gallery">
      {#each all as name (name)}<Card {name} />{/each}
    </div>
  </div>
</section>

<style>
  .showcase {
    position: relative;
    padding-block-start: var(--gutter);
  }
  #heading {
    font: 650 1.85rem/1.2 var(--font-sans);
    margin: 0;
    color: var(--accent);
  }
  aside {
    display: none;
  }
  .contents,
  .index {
    background: var(--surface);
    border: 1px solid var(--divider);
    border-radius: 0.5rem;
    padding: 0.5rem;
  }
  .contents {
    position: sticky;
    inset-block-start: 5.5rem;
    border-block-start: 3px solid var(--accent);
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    max-block-size: calc(100svb - 7rem);
  }
  .contents details {
    overflow: auto;
    overscroll-behavior: contain;
  }
  .contents a,
  summary {
    display: block;
    color: var(--ink);
    font-weight: 550;
    padding: 0.65rem;
    cursor: pointer;
  }
  summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    list-style: none;
    -webkit-user-select: none;
    user-select: none;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  summary::after {
    content: "";
    inline-size: 0.625rem;
    block-size: 0.625rem;
    background: currentColor;
    clip-path: polygon(10% 0, 95% 50%, 10% 100%);
  }
  details[open] > summary::after {
    rotate: 90deg;
  }
  .contents details a {
    font-size: 0.875rem;
    padding-block: 0.48rem;
    padding-inline-start: 1.65rem;
    color: var(--muted);
  }
  .contents a:hover,
  summary:hover,
  .contents a[aria-current] {
    background: var(--tint);
    color: var(--accent);
  }
  .index {
    margin-block: var(--gutter);
  }
  .index a {
    display: inline-block;
    padding: 0.55rem;
  }
  @media (width>68rem) {
    aside {
      display: block;
      position: absolute;
      inset-block: var(--gutter) 0;
      inset-inline-end: calc(100% + var(--gutter));
      inline-size: var(--side);
    }
    .index {
      display: none;
    }
  }
</style>
