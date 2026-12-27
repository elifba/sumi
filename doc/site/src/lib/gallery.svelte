<script lang="ts">
  import { Icon } from "@elifba/alef/ui"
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
        <summary>Start <Icon name="chevron" /></summary>
        <a href="/docs/drawing/">Get Started</a>
        <a href="/examples/" aria-current={page.url.pathname === "/examples/" ? "page" : undefined}>Examples</a>
      </details>
      <details>
        <summary>Reference <Icon name="chevron" /></summary>
        <a href="/docs/">Guides</a>
        <a href="/docs/math/">Math</a>
        <a href="/docs/geometry/">Geometry</a>
        <a href="/docs/agents/">Agents</a>
        <a href="/api/">API</a>
      </details>
    </div>
  </aside>
  <details class="example-index">
    <summary>
      {#if page.url.pathname === "/"}<h2 id="heading">Examples</h2>{:else}<h1 id="heading">Examples</h1>{/if}
      <Icon name="chevron" />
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
    display: block flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    cursor: pointer;
    list-style: none;
    user-select: none;
    padding: 0.6rem 0.55rem;
    font-weight: 650;
    color: var(--muted);
    border-radius: 0.35rem;

    &::-webkit-details-marker {
      display: none;
    }

    & > :global(svg) {
      flex: none;
      block-size: 1.75cap;
      inline-size: auto;

      @media (prefers-reduced-motion: no-preference) {
        transition: rotate 160ms var(--ease-out, ease-out);
      }
    }
  }
  .contents [open] summary {
    color: var(--ink);
  }
  @media (hover: hover) and (pointer: fine) {
    .contents a:hover,
    .contents summary:hover {
      background: var(--soft);
      color: var(--ink);
    }
  }
  .contents a:active,
  .contents summary:active {
    color: var(--ink);
  }
  .contents a[aria-current] {
    background: var(--tint);
    color: var(--ink);
    font-weight: 550;
    border-inline-start: 3px solid var(--accent);
  }
  .contents details[open] > summary > :global(svg) {
    rotate: 180deg;
  }
</style>
