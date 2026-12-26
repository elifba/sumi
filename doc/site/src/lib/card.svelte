<script lang="ts">
  import { Copy, Picture, moveTab, theme } from "@elifba/alef-ui"
  import { title } from "./title"
  import Code from "./code.svelte"
  import Icon from "./icon.svelte"
  import type { Token } from "./highlight"
  import { originals } from "./preview"
  import { listing, peekListing } from "./listing"
  let { name }: { name: string } = $props()
  const views = ["Preview", "SVGX", "SVG"]
  let mode = $state("Preview")
  let file = $derived("/examples/" + name)
  let format = $derived<"svgx" | "light" | "dark">(mode === "SVG" ? (theme.current ?? "light") : "svgx")
  let loaded = $state.raw<{ format: "svgx" | "light" | "dark"; tokens: Token[] } | null>(null)
  let tokens = $derived(
    mode === "Preview" ? null : loaded?.format === format ? loaded.tokens : peekListing(name, format),
  )
  let source = $derived(tokens ? tokens.map((token) => token.text).join("") : "")

  $effect(() => {
    if (mode === "Preview") return
    const wanted = format
    if (peekListing(name, wanted)) return
    let active = true
    void listing(name, wanted).then((result) => {
      if (active) loaded = { format: wanted, tokens: result }
    })
    return () => {
      active = false
    }
  })
</script>

<article id={name} aria-label={title(name)}>
  <div class="bar">
    <a href={file + "/"}>{title(name)}</a>
    <div role="tablist" aria-label={title(name) + " views"}>
      {#each views as view (view)}
        <button
          role="tab"
          aria-label={view}
          title={view === "Preview" ? "Preview" : view + " source"}
          id={name + "-" + view}
          aria-controls={name + "-panel"}
          tabindex={mode === view ? 0 : -1}
          onkeydown={moveTab}
          aria-selected={mode === view}
          onclick={() => (mode = view)}
        >
          {#if view === "Preview"}
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="2.3"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <rect x="3" y="3" width="18" height="18" rx="2.5" />
              <circle cx="8" cy="8" r="1" fill="currentColor" />
              <path d="m4 18 5-6 3 3 4-6 5 7" />
            </svg>
          {:else if view === "SVGX"}
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="2.3"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <use href="/examples/logo.svg#curve" transform="translate(2 2) scale(.333)" stroke-width="7" />
              <use
                href="/examples/logo.svg#curve"
                transform="translate(22 2) scale(-.333 .333)"
                stroke-width="7"
                opacity=".48"
              />
            </svg>
          {:else}
            <Icon name="source" />
          {/if}
        </button>
      {/each}
    </div>
  </div>
  <div role="tabpanel" id={name + "-panel"} aria-labelledby={name + "-" + mode}>
    <a class="drawing" href={file + "/"} aria-label={"Edit " + title(name)} hidden={mode !== "Preview"}>
      <Picture {...originals(name)} />
    </a>
    {#if mode !== "Preview"}
      <div class="source">
        <Copy value={source} />
        {#if tokens}
          <pre><Code {tokens} /></pre>
        {/if}
      </div>
    {/if}
  </div>
</article>

<style>
  article:target {
    border-color: var(--accent);
  }
  article {
    container-type: inline-size;
    min-inline-size: 0;
    border: 1px solid var(--divider);
    border-radius: 6px;
    overflow: clip;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
  }
  .bar {
    background: color-mix(in oklch, var(--border) 80%, var(--surface));
    display: flex;
    align-items: end;
    padding-block-start: 0.25rem;
    flex-wrap: wrap;
    border-block-end: 1px solid var(--border);
  }
  [role="tablist"] {
    display: flex;
    gap: 0.25rem;
  }
  @media (scripting: none) {
    [role="tablist"] {
      display: none;
    }
  }
  .bar a {
    margin-inline-end: auto;
    align-self: center;
    font-weight: 650;
    color: var(--ink);
    text-decoration: none;
    padding: 0.75rem;
  }
  @media (hover: hover) and (pointer: fine) {
    .bar a:hover {
      color: var(--accent);
    }
  }
  button {
    background: transparent;
    color: var(--muted);
    display: inline-grid;
    place-items: center;
    padding: 0;
    inline-size: clamp(48px, 5.5vi, 62px);
    block-size: 48px;
    border: 0;
    border-block-end: 2px solid transparent;
    border-end-start-radius: 0;
    border-end-end-radius: 0;
  }
  button[aria-selected="true"] {
    color: var(--ink);
    border-color: var(--accent);
    background: var(--surface);
  }
  @media (hover: hover) and (pointer: fine) {
    button:hover {
      background: var(--tint);
    }
  }
  :focus-visible {
    outline-offset: -3px;
  }
  .drawing:not([hidden]) {
    display: block;
  }
  .drawing,
  .source {
    block-size: clamp(15.5rem, calc(52.6svb - 3.4rem), 23.5rem);
  }
  @media (width <= 40rem) {
    .drawing,
    .source {
      block-size: 15.5rem;
    }
  }
  .drawing {
    background: var(--surface);
    padding: 11%;
  }
  @container (inline-size >= 37.5rem) {
    .drawing,
    .source {
      block-size: clamp(27.5rem, 60cqi, 30rem);
    }
    .drawing {
      padding: 3cqi;
    }
  }
  .source {
    position: relative;
    background: var(--surface);
  }
  .source :global(.icon) {
    position: absolute;
    inset-block-end: 0.25rem;
    inset-inline-end: 0.25rem;
    background: var(--surface);
  }
  @media (hover: hover) and (pointer: fine) {
    .source:not(:hover) :global(.icon:not(:focus-visible)) {
      opacity: 0;
      pointer-events: none;
    }
  }
  pre {
    overflow: auto;
    block-size: 100%;
    padding: 1rem;
    padding-inline-end: 3.25rem;
    margin: 0;
    font: 0.875rem/1.6 var(--font-mono);
    white-space: pre;
  }
</style>
