<script lang="ts">
  import Copy from "./copy.svelte"
  import Icon from "./icon.svelte"
  import Code from "./code.svelte"
  import { title } from "./title"
  import { untrack } from "svelte"
  type Field = { name: string; kind: string; default: number | string; range?: number[] }
  type Example = {
    name: string
    source: string
    modules: Record<string, string>
    params: Field[]
    style: Field[]
  }
  let { example }: { example: Example } = $props()
  const original = untrack(() => example)
  const url = "/examples/" + original.name + ".svg"
  let scroll = $state(0)
  let source = $state(original.source)
  let preview = $state(url)
  let status = $state("Original preview")
  let failure = $state("")
  let busy = $state(false)
  let changed = $state(false)
  let edited = $derived(source !== original.source)

  function reset() {
    source = original.source
    preview = url
    status = "Original preview"
    failure = ""
    changed = false
  }
  async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const params: Record<string, number> = {}
    const style: Record<string, string> = {}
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
          if (input instanceof HTMLElement) input.focus()
          return
        }
        params[name] = value
        values.push(name + " " + value)
      }
      for (const { name } of original.style) {
        style[name] = String(fields.get(name))
        values.push(name + " " + style[name])
      }
    }
    busy = true
    try {
      const { run } = await import("./run")
      const svg = await run({ source, modules: original.modules, params, style })
      const href = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
      const image = new Image()
      image.src = href
      await image.decode()
      preview = href
      status = "Preview updated" + (values.length ? " · " + values.join(", ") : "")
      changed = false
    } catch (error) {
      failure = error instanceof Error ? error.message : "Could not draw the example."
    } finally {
      busy = false
    }
  }
</script>

<h1>{title(original.name)}</h1>
{#if original.name === "dots"}
  <p>Change Gap and select Run. <a href="/dsl/#Tile.X">Tile.X</a> fits as many whole dots as the row allows.</p>
{:else if original.name === "snowflake"}
  <p>Branch geometry from <a href="https://svg-tutorial.com/svg/use">SVG Tutorial</a>.</p>
{/if}
<form
  onsubmit={submit}
  onreset={reset}
  oninput={() => {
    changed = true
    failure = ""
  }}
  novalidate
>
  <fieldset disabled={busy}>
    <legend>Drawing editor</legend>
    <div class="workspace">
      <section aria-label="Drawing">
        <div class="bar">
          Preview
          <a
            class="icon"
            href={preview}
            download={original.name + ".svg"}
            aria-label="Download SVG"
            title="Download SVG"
          >
            <Icon name="download" />
          </a>
        </div>
        <img class="preview" alt={title(original.name) + " preview"} src={preview} />
      </section>
      <section aria-label="Source">
        <div class="bar">
          <label for="source">SVGX</label>
          <div class="actions">
            <button type="submit" class="icon run" title="Run" aria-label="Run"><Icon name="run" /></button>
            <button type="reset" class="icon" title="Reset" aria-label="Reset"><Icon name="reset" /></button>
            <Copy {source} />
          </div>
        </div>
        <div class="editor">
          <div aria-hidden="true" class="mirror" style:transform={"translateY(-" + scroll + "px)"}>
            <Code {source} />
          </div>
          <textarea
            id="source"
            aria-label="SVGX source"
            onscroll={(event) => (scroll = event.currentTarget.scrollTop)}
            defaultValue={original.source}
            bind:value={source}
            spellcheck="false"
            autocapitalize="off"></textarea>
        </div>
      </section>
    </div>
    <p role="status">{busy ? "Running SVGX…" : status}{changed ? " · Changes pending" : ""}</p>
    {#if failure}<p role="alert">{failure} The preview still shows the last valid drawing.</p>{/if}
    {#if original.params.length || original.style.length}
      {#if edited}
        <p>Edited code uses the defaults in the source. Reset to use the controls again.</p>
      {:else}
        <div class="fields">
          {#each original.params as field (field.name)}
            {@const name = field.name}
            <label>
              {title(name)}
              {#if field.range}<small>({field.range.join("–")})</small>{/if}
              <input
                type="number"
                {name}
                defaultValue={field.default}
                min={field.range?.[0]}
                max={field.range?.[1]}
                step={field.kind === "int" ? 1 : "any"}
                required
              />
            </label>
          {/each}
          {#each original.style as field (field.name)}
            {@const name = field.name}
            <label>{title(name)}<input type="color" {name} defaultValue={String(field.default)} /></label>
          {/each}
        </div>
      {/if}
    {/if}
  </fieldset>
  <noscript>Enable JavaScript to run changes.</noscript>
  {#each Object.keys(original.modules) as file (file)}
    <a href={"/examples/" + file.slice(2, -5) + "/"}>Read {file}</a>
  {/each}
</form>

<style>
  .workspace {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--gutter);
    --height: clamp(18rem, 51svb, 29rem);
  }
  section {
    border: 1px solid var(--divider);
    border-radius: 6px;
    overflow: clip;
    min-inline-size: 0;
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
    object-fit: contain;
    padding: 7%;
    background: white;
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
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    tab-size: 2;
    font: 0.875rem/1.6 var(--font-mono);
    border: 0;
    scrollbar-gutter: stable;
  }
  .mirror {
    position: absolute;
    inset: 0 0 auto;
    overflow: hidden;
    pointer-events: none;
  }
  textarea {
    position: relative;
    block-size: 100%;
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
    .editor {
      block-size: 17rem;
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
