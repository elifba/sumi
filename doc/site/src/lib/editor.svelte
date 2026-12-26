<script lang="ts">
  import { Copy, Icon as AlefIcon, Picture, moveTab, theme } from "@elifba/alef-ui"
  import { originals, type Pair } from "./preview"
  import Icon from "./icon.svelte"
  import Code from "./code.svelte"
  import type { Token } from "./highlight"
  import { title } from "./title"
  import { onMount, tick, untrack } from "svelte"

  type Example = (typeof import("./examples.json"))[number]
  type ParamField = Example["params"][number] & {
    options?: readonly string[]
    step?: number
  }
  type StyleField = Example["style"][number] & {
    options?: readonly string[]
  }

  let { example, compact = false }: { example: Example; compact?: boolean } = $props()
  const id = $props.id()
  const original = untrack(() => example)
  const paramFields = original.params as ParamField[]
  const styleFields = original.style as StyleField[]
  const initial = originals(original.name)
  const modes = ["light", "dark"] as const
  let edits = $state<Record<string, string | boolean | number>>({})
  let scheme = $derived(theme.current ?? "light")
  let panel = $state("SVGX")
  let source = $state(original.source)
  let preview = $state.raw<Pair>(initial)
  let status = $state("Original preview")
  let failure = $state("")
  let interactive = $state(false)
  let busy = $state(false)
  let changed = $state(false)
  let edited = $derived(source !== original.source)
  let mirror = $state<HTMLDivElement | undefined>()
  let form = $state<HTMLFormElement | undefined>()
  let highlighter = $state.raw<((code: string) => Token[]) | undefined>()
  let tokens = $state.raw<Token[] | null>(null)
  let frame = 0

  function scheduleHighlight(text: string) {
    const fn = highlighter
    if (!fn) return
    if (frame) cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      frame = 0
      tokens = fn(text)
    })
  }

  onMount(() => {
    interactive = true
    let alive = true
    void import("./highlight").then((mod) => {
      if (!alive) return
      highlighter = mod.highlight
      tokens = mod.highlight(source)
    })
    return () => {
      alive = false
      if (frame) cancelAnimationFrame(frame)
    }
  })

  function isCompound(field: ParamField) {
    return Array.isArray(field.default) && field.kind !== "choices"
  }

  function reset() {
    source = original.source
    preview = initial
    edits = {}
    status = "Original preview"
    failure = ""
    changed = false
    scheduleHighlight(source)
  }

  function onKeydown(event: KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault()
      form?.requestSubmit()
    }
  }

  async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const params: Record<string, unknown> = {}
    const values: string[] = []
    failure = ""
    if (!edited) {
      for (const field of paramFields) {
        const { name } = field
        const label = title(name.replace(/[A-Z]/g, (c) => " " + c.toLowerCase()))
        if (field.kind === "bool") {
          const checked = fields.get(name) === "on"
          params[name] = checked
          values.push(name + " " + checked)
        } else if (field.kind === "choice" || field.kind === "enum" || field.kind === "paper") {
          const raw = String(fields.get(name) ?? "")
          params[name] = raw
          values.push(name + " " + raw)
        } else if (field.kind === "choices") {
          const picked = fields.getAll(name).map(String)
          params[name] = picked
          values.push(name + " [" + picked.join(", ") + "]")
        } else if (field.kind === "text" || field.kind === "font" || field.kind === "color") {
          const raw = String(fields.get(name) ?? "")
          params[name] = raw
          values.push(name + " " + raw)
        } else if (isCompound(field)) {
          const raw = String(fields.get(name) ?? "").trim()
          const nums = raw ? raw.split(",").map((part) => Number(part.trim())) : []
          if (!nums.length || nums.some((n) => !Number.isFinite(n))) {
            failure = label + " must be comma-separated numbers."
            const input = event.currentTarget.elements.namedItem(name)
            panel = "Parameters"
            await tick()
            if (input instanceof HTMLElement) input.focus()
            return
          }
          params[name] = nums
          values.push(name + " [" + nums.join(", ") + "]")
        } else {
          const value = Number(fields.get(name))
          const bounds = field.range
          if (
            !fields.get(name) ||
            !Number.isFinite(value) ||
            (field.kind === "int" && !Number.isInteger(value)) ||
            (bounds && (value < bounds[0] || value > bounds[1]))
          ) {
            failure =
              label +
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
      const { run } = await import("./sandbox")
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
  bind:this={form}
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
          {#each theme.current ? [theme.current] : modes as mode (mode)}
            <a
              class={["icon", !theme.current && mode]}
              href={preview[mode]}
              download={original.name + ".svg"}
              aria-label="Download SVG"
              title="Download SVG"
            >
              <AlefIcon name="download" />
            </a>
          {/each}
        </div>
        <div class="preview"><Picture {...preview} alt={title(original.name) + " preview"} /></div>
      </section>
      <section aria-label="Source">
        <div class="bar">
          <div role="tablist" aria-label="Editor">
            {#each ["SVGX", "Parameters"] as view (view)}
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
                onkeydown={moveTab}
              >
                <Icon name={view === "SVGX" ? "source" : "parameters"} />
              </button>
            {/each}
          </div>
          <div class="actions">
            <button type="submit" class="icon run" title="Run (Ctrl/Cmd+Enter)" aria-label="Run">
              <Icon name="run" />
            </button>
            <button type="reset" class="icon" title="Reset" aria-label="Reset"><AlefIcon name="reset" /></button>
            {#if panel === "SVGX"}<Copy value={source} />{/if}
          </div>
        </div>
        <div id={id + "-panel-SVGX"} role="tabpanel" aria-labelledby={id + "-tab-SVGX"} hidden={panel !== "SVGX"}>
          <div class="editor">
            <div aria-hidden="true" class="mirror" bind:this={mirror}>
              {#if tokens}
                <Code {tokens} />
              {:else}
                <code class="alef-code">{source}</code>
              {/if}
            </div>
            <textarea
              {id}
              aria-label="SVGX source"
              wrap="off"
              onscroll={({ currentTarget: input }) => {
                if (mirror) mirror.style.transform = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`
              }}
              oninput={() => scheduleHighlight(source)}
              onkeydown={onKeydown}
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
              {#each paramFields as field (field.name)}
                {@const name = field.name}
                {@const label = title(name.replace(/[A-Z]/g, (c) => " " + c.toLowerCase()))}
                {#if field.kind === "choices" && field.options}
                  <fieldset class="choices">
                    <legend class="choice-legend">{label}</legend>
                    {#each field.options as option (option)}
                      <label class="choice-item">
                        <input
                          type="checkbox"
                          {name}
                          value={option}
                          defaultChecked={Array.isArray(field.default) && field.default.includes(option)}
                        />
                        {option}
                      </label>
                    {/each}
                  </fieldset>
                {:else}
                  <label>
                    <span>
                      {label}
                      {#if field.range}
                        <small>
                          {field.range.join("–")}
                          {field.kind === "int" || field.kind === "num" ? "" : field.kind}
                        </small>
                      {/if}
                    </span>
                    {#if field.kind === "bool"}
                      <input type="checkbox" {name} defaultChecked={Boolean(field.default)} />
                    {:else if (field.kind === "choice" || field.kind === "enum" || field.kind === "paper") && field.options}
                      <select {name} defaultValue={String(field.default)}>
                        {#each field.options as option (option)}
                          <option value={option}>{option}</option>
                        {/each}
                      </select>
                    {:else if field.kind === "color" && String(field.default).length === 7}
                      <input type="color" {name} defaultValue={String(field.default)} />
                    {:else if field.kind === "text" || field.kind === "font" || field.kind === "color"}
                      <input type="text" {name} defaultValue={String(field.default)} />
                    {:else if isCompound(field)}
                      <input
                        type="text"
                        {name}
                        defaultValue={(field.default as unknown as readonly unknown[]).join(", ")}
                        required
                      />
                    {:else}
                      <input
                        type="number"
                        {name}
                        defaultValue={field.default as number}
                        min={field.range?.[0]}
                        max={field.range?.[1]}
                        step={field.step ?? (field.kind === "int" ? 1 : "any")}
                        required
                      />
                    {/if}
                  </label>
                {/if}
              {/each}
              {#each styleFields as field (field.name)}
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
                  {:else if field.options}
                    <select
                      {name}
                      value={String(edits[name] ?? field[scheme])}
                      onchange={(event) => (edits[name] = event.currentTarget.value)}
                    >
                      {#each field.options as option (option)}
                        <option value={option}>{option}</option>
                      {/each}
                    </select>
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
  .fields :is(input, select) {
    margin: 0;
    min-inline-size: 0;
    font: inherit;
    font-variant-numeric: tabular-nums;
  }
  .fields select {
    color: inherit;
    background: var(--surface);
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--edge);
    border-radius: var(--radius);
    min-block-size: 44px;
  }
  .fields small {
    display: block;
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    align-items: center;
  }
  .choice-legend {
    position: static;
    clip-path: none;
    margin-block-end: 0.25rem;
  }
  .choice-item {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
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
