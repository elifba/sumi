<script lang="ts">
  import Card from "./card.svelte"
  import { title } from "./title"
  import { page } from "$app/state"

  import { gallery } from "./gallery"
  const all = Object.entries(gallery)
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
      <thead>
        <tr>
          <th>Example</th>
          <th>What to Inspect</th>
        </tr>
      </thead>
      <tbody>
        {#each all as [name, description] (name)}
          <tr>
            <td><a href={"#" + name}>{title(name)}</a></td>
            <td>{description}</td>
          </tr>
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
