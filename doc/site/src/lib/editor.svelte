<script lang="ts">
  import { Copy, Icon as AlefIcon, Picture, moveTab, theme } from "@elifba/alef-ui"
  import { originals, type Pair } from "./preview"
  import {
    choiceValue,
    choiceValues,
    fieldInputKind,
    fieldKey,
    fieldLabel,
    isHexColor,
    parseForm,
    type FieldMeta,
    type StyleFieldMeta,
  } from "./form"
  import Icon from "./icon.svelte"
  import Code from "./code.svelte"
  import type { Token } from "./highlight"
  import { title } from "./title"
  import { onMount, tick, untrack } from "svelte"

  type Example = (typeof import("./examples.json"))[number]

  let { example, compact = false }: { example: Example; compact?: boolean } = $props()
  const id = $props.id()
  const original = untrack(() => example)
  const paramFields = original.params as readonly FieldMeta[]
  const styleFields = original.style as readonly StyleFieldMeta[]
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
  let timer: ReturnType<typeof setTimeout> | undefined
  let controller: AbortController | undefined

  function scheduleHighlight(text: string) {
    const fn = highlighter
    if (!fn) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = undefined
      tokens = fn(text)
    }, 60)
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
      if (timer) clearTimeout(timer)
      controller?.abort()
    }
  })

  function reset() {
    controller?.abort()
    controller = undefined
    source = original.source
    preview = initial
    edits = {}
    status = "Original preview"
    failure = ""
    changed = false
    scheduleHighlight(source)
  }

  async function focusField(formEl: HTMLFormElement, fieldName: string) {
    panel = "Parameters"
    await tick()
    const input = formEl.elements.namedItem(fieldName)
    if (input instanceof HTMLElement) input.focus()
    else if (input instanceof RadioNodeList && input[0] instanceof HTMLElement) input[0].focus()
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
    let params: Record<string, unknown> = {}
    let style: Record<string, unknown> = {}
    let values: string[] = []
    failure = ""
    if (!edited) {
      const parsed = parseForm(paramFields, styleFields, fields, edits)
      if (!parsed.ok) {
        failure = parsed.message
        await focusField(event.currentTarget, parsed.fieldName)
        return
      }
      params = parsed.params
      style = parsed.style
      values = parsed.summary
    }
    busy = true
    const current = new AbortController()
    controller = current
    try {
      const { run } = await import("./sandbox")
      preview = await run({ source, modules: original.modules, params, style }, current.signal)
      status = "Preview updated" + (values.length ? " · " + values.join(", ") : "")
      changed = false
    } catch (error) {
      if (current.signal.aborted) return
      failure = error instanceof Error ? error.message : "Could not draw the example."
    } finally {
      if (controller === current) controller = undefined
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
                class="icon labeled"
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
                <Icon name={view === "SVGX" ? "source" : "parameters"} /><span>{view}</span>
              </button>
            {/each}
          </div>
          <div class="actions">
            <button type="submit" class="icon labeled run" title="Run (Ctrl/Cmd+Enter)" aria-label="Run">
              <Icon name="run" /><span>Run</span>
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
                {@const name = fieldKey("param", field.name)}
                {@const label = fieldLabel(field.name)}
                {@const inputKind = fieldInputKind(field)}
                {@const options = choiceValues(field)}
                {#if inputKind === "choices"}
                  <fieldset class="choices">
                    <legend class="choice-legend">{label}</legend>
                    {#each options as option (option.value)}
                      <label class="choice-item">
                        <input
                          type="checkbox"
                          {name}
                          value={option.value}
                          defaultChecked={Array.isArray(field.default) && field.default.includes(option.raw)}
                        />
                        {option.label}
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
                          {field.kind === "int" || field.kind === "num"
                            ? ""
                            : field.kind === "text"
                              ? "chars"
                              : field.kind}
                        </small>
                      {/if}
                    </span>
                    {#if inputKind === "checkbox"}
                      <input type="checkbox" {name} defaultChecked={Boolean(field.default)} />
                    {:else if inputKind === "select"}
                      <select {name} defaultValue={choiceValue(field.default)}>
                        {#each options as option (option.value)}
                          <option value={option.value}>{option.label}</option>
                        {/each}
                      </select>
                    {:else if inputKind === "color"}
                      <input type="color" {name} defaultValue={String(field.default)} />
                    {:else if inputKind === "text"}
                      <input
                        type="text"
                        {name}
                        defaultValue={field.kind === "paper" ? choiceValue(field.default) : String(field.default ?? "")}
                      />
                    {:else if inputKind === "compound"}
                      <input
                        type="text"
                        {name}
                        defaultValue={(field.default as readonly unknown[]).join(", ")}
                        required={field.kind !== "numbers"}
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
                {@const name = fieldKey("style", field.name)}
                {@const currentValue = edits[field.name] ?? field[scheme]}
                {@const options = choiceValues(field)}
                <label>
                  {fieldLabel(field.name)}
                  {#if field.kind === "bool"}
                    <input
                      type="checkbox"
                      {name}
                      defaultChecked={Boolean(field[scheme])}
                      checked={Boolean(currentValue)}
                      onchange={(event) => (edits[field.name] = event.currentTarget.checked)}
                    />
                  {:else if field.kind === "color" && isHexColor(currentValue)}
                    <input
                      type="color"
                      {name}
                      defaultValue={String(field[scheme])}
                      value={String(currentValue)}
                      oninput={(event) => (edits[field.name] = event.currentTarget.value)}
                    />
                  {:else if field.kind === "color"}
                    <input
                      type="text"
                      {name}
                      defaultValue={String(field[scheme])}
                      value={String(currentValue)}
                      oninput={(event) => (edits[field.name] = event.currentTarget.value)}
                    />
                  {:else if options.length}
                    <select
                      {name}
                      value={choiceValue(currentValue)}
                      onchange={(event) => {
                        const match = options.find((item) => item.value === event.currentTarget.value)
                        if (match) edits[field.name] = match.raw as string | number | boolean
                      }}
                    >
                      {#each options as option (option.value)}
                        <option value={option.value}>{option.label}</option>
                      {/each}
                    </select>
                  {:else}
                    <input
                      type="number"
                      min={field.range?.[0]}
                      max={field.range?.[1]}
                      step={field.step ?? "any"}
                      {name}
                      defaultValue={Number(field[scheme])}
                      value={Number(currentValue)}
                      oninput={(event) => (edits[field.name] = event.currentTarget.valueAsNumber)}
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
    display: block flex;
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
    scrollbar-gutter: stable;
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
    display: inline flex;
    align-items: center;
    min-block-size: 44px;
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
  .compact textarea:focus-visible {
    outline: 2px solid transparent;
    box-shadow: inset 0 -3px var(--keyboard-focus);
  }
  .bar {
    display: block flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: nowrap;
    gap: 0.25rem;
    font-weight: 650;
    min-block-size: 3.25rem;
    padding-inline: 1rem 0.25rem;
    background: color-mix(in oklch, var(--border) 80%, var(--surface));

    &:has([role="tablist"]) {
      container: bar / inline-size;
      padding-inline: 0.25rem;
    }
  }
  .actions {
    flex-wrap: nowrap;
    gap: 0.15rem;
  }
  .labeled {
    display: inline flex;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    padding-inline: 0.55rem;
    font-size: 0.85rem;
    white-space: nowrap;

    & > span {
      text-box: trim-both cap alphabetic;
    }

    & > :global(svg) {
      flex: none;
      block-size: 1.25cap;
      inline-size: auto;
    }
  }
  @container bar (inline-size < 22rem) {
    .labeled[aria-label="SVGX"] {
      padding-inline: 0;

      & > span {
        display: none;
      }
    }
  }
  @container bar (inline-size < 18rem) {
    .labeled {
      padding-inline: 0;

      & > span {
        display: none;
      }
    }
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
