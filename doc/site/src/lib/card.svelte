<script lang="ts">
  import { title } from "./title"
  import Copy from "./copy.svelte"
  import Code from "./code.svelte"
  let { name }: { name: string } = $props()
  const views = ["Preview", "SVGX", "SVG"]
  let mode = $state("Preview")
  function move(event: KeyboardEvent & { currentTarget: HTMLButtonElement }, i: number) {
    const next: Record<string, number> = {
      ArrowDown: i + 1,
      ArrowRight: i + 1,
      ArrowLeft: i - 1,
      ArrowUp: i - 1,
      Home: 0,
      End: views.length - 1,
    }
    if (!Object.hasOwn(next, event.key)) return
    event.preventDefault()
    mode = views[(next[event.key] + views.length) % views.length]
    document.getElementById(name + "-" + mode)?.focus()
  }
  let file = $derived("/examples/" + name)
  async function read(url: string) {
    const response = await fetch(url)
    if (!response.ok) throw new Error("Cannot load this file.")
    return response.text()
  }
</script>

<article id={name} aria-label={title(name)}>
  <div class="bar">
    <a href={file + "/"}>{title(name)}</a>
    <div role="tablist" aria-label={title(name) + " views"}>
      {#each views as view, i (view)}
        <button
          role="tab"
          aria-label={view}
          title={view === "Preview" ? "Preview" : view + " source"}
          id={name + "-" + view}
          aria-controls={name + "-panel"}
          tabindex={mode === view ? 0 : -1}
          onkeydown={(e) => move(e, i)}
          aria-selected={mode === view}
          onclick={() => (mode = view)}
        >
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
            {#if view === "Preview"}
              <rect x="3" y="3" width="18" height="18" rx="2.5" />
              <circle cx="8" cy="8" r="1" fill="currentColor" />
              <path d="m4 18 5-6 3 3 4-6 5 7" />
            {:else if view === "SVGX"}
              <use href="/examples/logo.svg#curve" transform="translate(2 2) scale(.333)" stroke-width="7" />
              <use
                href="/examples/logo.svg#curve"
                transform="translate(22 2) scale(-.333 .333)"
                stroke-width="7"
                opacity=".48"
              />
            {:else}
              <path d="m6 7-5 5 5 5m12-10 5 5-5 5M14 4l-4 16" />
            {/if}
          </svg>
        </button>
      {/each}
    </div>
  </div>
  <div role="tabpanel" id={name + "-panel"} aria-labelledby={name + "-" + mode}>
    {#if mode === "Preview"}
      <a class="drawing" href={file + "/"} aria-label={"Edit " + title(name)}>
        <img loading="lazy" src={file + ".svg"} alt="" />
      </a>
    {:else}
      <div class="source">
        {#await read(file + "." + mode.toLowerCase())}
          <p role="status">Loading…</p>
        {:then source}
          <Copy {source} />
          <pre><Code {source} svg={mode === "SVG"} /></pre>
        {:catch}
          <p role="alert">Cannot load this file. Select Preview to open the drawing.</p>
        {/await}
      </div>
    {/if}
  </div>
</article>

<style>
  article:target {
    border-color: var(--accent);
  }
  article {
    min-inline-size: 0;
    border: 1px solid var(--divider);
    border-radius: 6px;
    overflow: clip;
    display: grid;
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
  .bar a:hover {
    color: var(--accent);
  }
  button {
    background: transparent;
    color: var(--muted);
    display: inline-grid;
    place-items: center;
    padding: 0;
    inline-size: clamp(44px, 5vi, 56px);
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
  button:hover {
    background: var(--tint);
  }
  :focus-visible {
    outline-offset: -3px;
  }
  .drawing,
  .source {
    display: block;
    block-size: clamp(15.5rem, calc(52.6svb - 3.4rem), 23.5rem);
    background: var(--surface);
  }
  @media (width<=40rem) {
    .drawing,
    .source {
      block-size: 15.5rem;
    }
  }
  .drawing {
    background: white;
    padding: 11%;
  }
  img {
    display: block;
    inline-size: 100%;
    block-size: 100%;
    object-fit: contain;
  }
  .source {
    overflow: auto;
    padding: 1rem;
  }
  pre {
    margin: 0;
    font: 0.875rem/1.6 var(--font-mono);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
