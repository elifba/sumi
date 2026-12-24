<script lang="ts">
  import Card from "./card.svelte"
  import { title } from "./title"
  import { page } from "$app/state"

  const all = Object.entries({
    pokey: "A path draws the body and two circles form the eyes",
    pacman: "A mask shapes the face and Tile.X repeats the dots",

    orb: "A radial gradient gives a circle depth",
    heart: "Adjust the depth of a heart made of arcs and quadratic Béziers",

    stars: "Tile one star across four rows and columns",
    meter: "Light up part of a row by changing each bar’s opacity",

    rosette: "Rotate an ellipse twelve times around the center",
    dots: "Fit a row of dots to a fixed width as the gap and radius change",

    clover: "Four rotations of a single leaf",
    tulips: "Rotate a leaf around the corners of a square",

    snowflake: "Repeat a branch at 60° intervals",
    gear: "A circular mask cuts a hole through the wheel and its teeth",

    fan: "Rotate rectangles around a pivot and vary their opacity",
    weave: "Clip a striped pattern and center a circle",

    grid: "Color each cell by its row and column",
    checkers: "Row and column numbers determine where the pieces go",

    logo: "Two copies of one curve form a reusable logo",
    logos: "Measure the logo and vary its opacity by diagonal",

    ruler: "Separate major and minor marks into layers",
    protractor: "Reuse the ruler marks and keep the labels upright",

    hatch: "Parallel lines stop at the edge of an ellipse",
    arc: "Length, endpoints and bounds of an elliptical arc",

    bearings: "Turn a needle through zero degrees along the shorter arc",
    bezier: "Raise the crown of a cubic Bézier and space marks along it",

    arch: "Fit a pen stroke inside a slanted box",
    arches: "Measure the arch and fill the space below the first row",

    squared: "Adjust grid dimensions and line spacing",
    copperplate: "Slanted guides restart at each row of the grid",
  })
</script>

<section class="showcase" id="examples" aria-labelledby="heading">
  <aside>
    <div class="contents">
      <details open>
        <summary>Start</summary>
        <a href="/docs/draw/">Get Started</a>
        <a href="/examples/" aria-current={page.url.pathname === "/examples/" ? "page" : undefined}>Examples</a>
      </details>
      <details>
        <summary>Reference</summary>
        <a href="/docs/">Guides</a>
        <a href="/docs/math/">Math</a>
        <a href="/geometry/">Geometry</a>
        <a href="/docs/agents/">Agents</a>
        <a href="/api/">API Reference</a>
      </details>
    </div>
  </aside>
  <details class="example-index">
    <summary>
      {#if page.url.pathname === "/"}<h2 id="heading">Examples</h2>{:else}<h1 id="heading">Examples</h1>{/if}
    </summary>
    <table>
      <thead><tr><th>Example</th><th>What to Inspect</th></tr></thead>
      <tbody>
        {#each all as [name, description] (name)}
          <tr><td><a href={"#" + name}>{title(name)}</a></td><td>{description}</td></tr>
        {/each}
      </tbody>
    </table>
  </details>
  <div class="gallery">
    {#each all as [name] (name)}<Card {name} />{/each}
  </div>
</section>

<style>
  .showcase {
    position: relative;
    padding-block-start: var(--gutter);
  }
  aside {
    display: none;
  }
  @media (width > 68rem) {
    aside {
      display: block;
      position: absolute;
      inset-block: var(--gutter) 0;
      inset-inline-end: calc(100% + var(--gutter));
      inline-size: var(--side);
    }
  }
  .contents {
    position: sticky;
    inset-block-start: 5rem;
    max-block-size: calc(100svb - 7rem);
    overflow: auto;
    overscroll-behavior: contain;
    padding: 0.5rem;
    background: var(--surface);
    border: 1px solid var(--divider);
    border-block-start: 3px solid var(--accent);
    border-radius: 0.5rem;
    font-size: 0.95rem;
  }
  .contents details + details {
    margin-block-start: 0.35rem;
    padding-block-start: 0.35rem;
    border-block-start: 1px solid var(--border);
  }
  .contents a {
    display: block;
    padding: 0.58rem 0.65rem;
    border-radius: 0.35rem;
    color: var(--muted);
  }
  .contents summary {
    display: flex;
    align-items: center;
    cursor: pointer;
    list-style: none;
    user-select: none;
    justify-content: space-between;
    padding: 0.6rem 0.55rem;
    font-weight: 650;
    color: var(--muted);
    border-radius: 0.35rem;
  }
  .contents summary::after {
    content: "›";
    font-size: 1rem;
    line-height: 1;
  }
  .contents [open] summary {
    color: var(--ink);
  }
  .contents a:hover,
  .contents summary:hover {
    background: var(--soft);
    color: var(--ink);
  }
  .contents a[aria-current] {
    background: var(--tint);
    color: var(--ink);
    font-weight: 550;
    border-inline-start: 3px solid var(--accent);
  }
  .contents summary::-webkit-details-marker {
    display: none;
  }
  .contents details[open] > summary::after {
    rotate: 90deg;
  }
  .example-index summary {
    color: var(--accent);
  }
  table {
    inline-size: 100%;
    border: 1px solid var(--border);
    border-radius: 0.5rem;
    border-spacing: 0;
    margin-block-end: var(--gutter);
    text-align: start;
    font-size: 0.9rem;
  }
  th,
  td {
    padding: 0.6rem 0.875rem;
    vertical-align: top;
    overflow-wrap: anywhere;
  }
  th {
    text-align: start;
    color: var(--muted);
    background: var(--soft);
    font-size: 0.8rem;
    font-weight: 600;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }
  th:first-child,
  td:first-child {
    inline-size: 1%;
    white-space: nowrap;
    border-inline-end: 1px solid var(--border);
    font-weight: 550;
  }
  td {
    border-block-start: 1px solid var(--border);
  }
</style>
