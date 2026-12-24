<script lang="ts">
  import Preview from "./preview.svelte"
  import { originals, theme, type Pair } from "./theme"
  import Copy from "./copy.svelte"
  import Icon from "./icon.svelte"
  import Code from "./code.svelte"
  import { highlight } from "./highlight"
  import { title } from "./title"
  import { move } from "./tabs"
  import { onMount, tick, untrack } from "svelte"
  type Example = (typeof import("./examples.json"))[number]
  let { example, compact = false }: { example: Example; compact?: boolean } = $props()
  const id = $props.id()
  const original = untrack(() => example)
  const initial = originals(original.name)
  const modes = ["light", "dark"] as const
  let edits = $state<Record<string, string | boolean | number>>({})
  let scheme = $derived($theme ?? "light")
  let panel = $state("SVGX")
  let offset = $state("")
  let source = $state(original.source)
  let preview = $state.raw<Pair>(initial)
  let status = $state("Original preview")
  let failure = $state("")
  let interactive = $state(false)
  let busy = $state(false)
  let changed = $state(false)
  let edited = $derived(source !== original.source)

  onMount(() => {
    interactive = true
  })

  function reset() {
    source = original.source
    preview = initial
    edits = {}
    status = "Original preview"
    failure = ""
    changed = false
  }
  async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const params: Record<string, number> = {}
    const values: string[] = []
    failure = ""
    if (!edited) {
      for (const field of original.params) {
        const { name } = field
        const value = Number(fields.get(name))
        const bounds = field.range
        if (
          !fields.get(name) ||
          !Number.isFinite(value) ||
          (field.kind === "int" && !Number.isInteger(value)) ||
          (bounds && (value < bounds[0] || value > bounds[1]))
        ) {
          failure =
            title(name) +
            " must be " +
            (field.kind === "int" ? "a whole number" : "a number") +
            (bounds ? " from " + bounds.join(" to ") : "") +
            "."
          const input = event.currentTarget.elements.namedItem(name)
          panel = "Parameters"
          await tick()
          if (input instanceof HTMLElement) input.focus()
          return
        }
        params[name] = value
        values.push(name + " " + value)
      }
      for (const [name, value] of Object.entries(edits)) {
        if (typeof value === "number" && !Number.isFinite(value)) {
          failure = title(name) + " must be a finite number."
          const input = event.currentTarget.elements.namedItem(name)
          panel = "Parameters"
          await tick()
          if (input instanceof HTMLElement) input.focus()
          return
        }
        values.push(name + " " + value)
      }
    }
    busy = true
    try {
      const { run } = await import("./run")
      preview = await run({ source, modules: original.modules, params, style: edited ? {} : { ...edits } })
      status = "Preview updated" + (values.length ? " · " + values.join(", ") : "")
      changed = false
    } catch (error) {
      failure = error instanceof Error ? error.message : "Could not draw the example."
    } finally {
      busy = false
    }
  }
</script>

<form
  class={{ compact }}
  onsubmit={submit}
  onreset={reset}
  oninput={() => {
    changed = true
    failure = ""
  }}
  novalidate
>
  <fieldset disabled={!interactive || busy}>
    <legend>{title(original.name)}</legend>
    <div class="workspace">
      <section aria-label="Drawing">
        <div class="bar">
          Preview
          {#each $theme ? [$theme] : modes as mode (mode)}
            <a
              class={["icon", !$theme && mode]}
              href={preview[mode]}
              download={original.name + ".svg"}
              aria-label="Download SVG"
              title="Download SVG"
            >
              <Icon name="download" />
            </a>
          {/each}
        </div>
        <div class="preview"><Preview alt={title(original.name) + " preview"} images={preview} /></div>
      </section>
      <section aria-label="Source">
        <div class="bar">
          <div role="tablist" aria-label="Editor">
            {#each ["SVGX", "Parameters"] as view, i (view)}
              <button
                type="button"
                class="icon"
                role="tab"
                id={id + "-tab-" + view}
                aria-controls={id + "-panel-" + view}
                aria-label={view}
                title={view}
                aria-selected={panel === view}
                tabindex={panel === view ? 0 : -1}
                onclick={() => (panel = view)}
                onkeydown={(e) => move(e, i)}
              >
                <Icon name={view === "SVGX" ? "source" : "parameters"} />
              </button>
            {/each}
          </div>
          <div class="actions">
            <button type="submit" class="icon run" title="Run" aria-label="Run"><Icon name="run" /></button>
            <button type="reset" class="icon" title="Reset" aria-label="Reset"><Icon name="reset" /></button>
            {#if panel === "SVGX"}<Copy {source} />{/if}
          </div>
        </div>
        <div id={id + "-panel-SVGX"} role="tabpanel" aria-labelledby={id + "-tab-SVGX"} hidden={panel !== "SVGX"}>
          <div class="editor">
            <div aria-hidden="true" class="mirror" style:transform={offset}>
              <Code tokens={highlight(source)} />
            </div>
            <textarea
              {id}
              aria-label="SVGX source"
              wrap="off"
              onscroll={({ currentTarget: input }) => {
                offset = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`
              }}
              defaultValue={original.source}
              bind:value={source}
              spellcheck="false"
              autocapitalize="off"></textarea>
          </div>
        </div>
        <div
          id={id + "-panel-Parameters"}
          role="tabpanel"
          aria-labelledby={id + "-tab-Parameters"}
          hidden={panel !== "Parameters"}
        >
          {#if edited}
            <p>Edited code uses its own defaults. Reset to use the original parameters.</p>
          {/if}
          <div hidden={edited}>
            <div class="fields">
              {#each original.params as field (field.name)}
                {@const name = field.name}
                <label>
                  <span>
                    {title(name.replace(/[A-Z]/g, (c) => " " + c.toLowerCase()))}
                    {#if field.range}
                      <small>
                        {field.range.join("–")}
                        {field.kind === "int" || field.kind === "num" ? "" : field.kind}
                      </small>
                    {/if}
                  </span>
                  <input
                    type="number"
                    {name}
                    defaultValue={field.default}
                    min={field.range?.[0]}
                    max={field.range?.[1]}
                    step={"step" in field ? field.step : field.kind === "int" ? 1 : "any"}
                    required
                  />
                </label>
              {/each}
              {#each original.style as field (field.name)}
                {@const name = field.name}
                <label>
                  {title(name)}
                  {#if field.kind === "bool"}
                    <input
                      type="checkbox"
                      {name}
                      defaultChecked={Boolean(field[scheme])}
                      checked={Boolean(edits[name] ?? field[scheme])}
                      onchange={(event) => (edits[name] = event.currentTarget.checked)}
                    />
                  {:else if field.kind === "color" && String(field[scheme]).length === 7}
                    <input
                      type="color"
                      {name}
                      defaultValue={String(field[scheme])}
                      value={String(edits[name] ?? field[scheme])}
                      oninput={(event) => (edits[name] = event.currentTarget.value)}
                    />
                  {:else if field.kind === "color"}
                    <input
                      type="text"
                      {name}
                      defaultValue={String(field[scheme])}
                      value={String(edits[name] ?? field[scheme])}
                      oninput={(event) => (edits[name] = event.currentTarget.value)}
                    />
                  {:else}
                    <input
                      type="number"
                      step="any"
                      {name}
                      defaultValue={Number(field[scheme])}
                      value={Number(edits[name] ?? field[scheme])}
                      oninput={(event) => (edits[name] = event.currentTarget.valueAsNumber)}
                    />
                  {/if}
                </label>
              {/each}
            </div>
          </div>
        </div>
        {#if failure}<p role="alert">{failure} The preview still shows the last valid drawing.</p>{/if}
      </section>
    </div>
    <p role="status">{busy ? "Running SVGX…" : status}{changed ? " · Changes pending" : ""}</p>
  </fieldset>
</form>

<style>
  form {
    padding-block: var(--gutter);
  }
  [role="status"] {
    position: absolute;
    clip-path: inset(50%);
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
  }
  [role="alert"] {
    margin: 0;
    padding: 0.65rem 1rem;
    background: var(--soft);
  }
  [role="tablist"] {
    display: flex;
    margin-inline-start: -0.75rem;
  }
  [role="tab"] {
    border-radius: var(--radius) var(--radius) 0 0;
    border-block-end: 2px solid transparent;
  }
  [role="tab"][aria-selected="true"] {
    color: var(--accent);
    border-color: currentColor;
    background: var(--surface);
  }
  .fields {
    display: flex;
    flex-direction: column;
    gap: var(--gap);
    padding: var(--gutter);
    block-size: var(--height);
    overflow: auto;
  }
  .fields label {
    display: grid;
    align-items: center;
    gap: 0.6rem;
    grid-template-columns: minmax(0, 1fr) minmax(6rem, 40%);
  }
  .fields input {
    margin: 0;
    min-inline-size: 0;
    font: inherit;
    font-variant-numeric: tabular-nums;
  }
  .fields small {
    display: block;
  }
  input[type="color"] {
    padding: 0.25rem;
    cursor: pointer;
  }
  .workspace {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--gutter);
    --height: clamp(20rem, 100svb - 12rem, 36rem);
  }
  section {
    border: 1px solid var(--divider);
    border-radius: 6px;
    overflow: clip;
    min-inline-size: 0;
  }
  .compact {
    padding-block: var(--gap) 0;
  }
  .compact .workspace {
    --height: clamp(17rem, 42svb, 24rem);
    gap: var(--gap);
  }
  .compact section {
    border: 0;
    border-radius: 0;
  }
  @media (prefers-color-scheme: dark) {
    a.light {
      display: none;
    }
  }
  @media (prefers-color-scheme: light) {
    a.dark {
      display: none;
    }
  }
  .compact .bar {
    min-block-size: 2.75rem;
    background: var(--soft);
  }
  @media (forced-colors: none) {
    .compact textarea:focus-visible {
      outline: none;
      box-shadow: inset 0 -3px var(--keyboard-focus);
    }
  }
  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-weight: 650;
    min-block-size: 3.25rem;
    padding-inline: 1rem 0.25rem;
    background: color-mix(in oklch, var(--border) 80%, var(--surface));
  }
  .actions {
    gap: 0.15rem;
  }
  .run {
    color: var(--accent);
  }
  .preview,
  .editor {
    display: block;
    inline-size: 100%;
    block-size: var(--height);
  }
  .preview {
    padding: 7%;
    background: var(--surface);
  }
  .editor {
    position: relative;
    overflow: clip;
    background: var(--surface);
  }
  .mirror,
  textarea {
    display: block;
    inline-size: 100%;
    margin: 0;
    padding: 1rem;
    white-space: pre;
    tab-size: 2;
    font: 0.875rem/1.6 var(--font-mono);
    border: 0;
    scrollbar-gutter: stable;
  }
  .mirror {
    position: absolute;
    inset: 0 0 auto;
    pointer-events: none;
  }
  textarea {
    position: relative;
    block-size: 100%;
    overflow: auto;
    resize: none;
    background: transparent;
    caret-color: var(--ink);
    color: transparent;
  }
  textarea:focus-visible {
    outline-offset: -3px;
  }
  textarea::selection {
    background: color-mix(in oklch, var(--accent) 25%, transparent);
  }
  @container (width<40rem) {
    .workspace {
      grid-template-columns: minmax(0, 1fr);
    }
    .preview {
      block-size: clamp(10rem, 52cqi, 16rem);
    }
    .editor,
    .fields {
      block-size: min(var(--height), clamp(17rem, 55svb, 32rem));
    }
  }
  @media (scripting: none) {
    [role="tablist"] {
      display: none;
    }
  }
  @media (forced-colors: active), (scripting: none) {
    textarea {
      color: var(--ink);
    }
    .mirror {
      display: none;
    }
  }
</style>
