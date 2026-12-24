<script lang="ts">
  import topics from "./topics.json"
  import { gallery } from "./gallery"
  import { title } from "./title"
  import { reference } from "./reference"
  const items = [
    ...topics.map(({ title: name, href }) => ({ name, href, kind: "Guide" })),
    ...reference.map(({ name }) => ({ name, href: "/api/#" + name, kind: "API" })),
    ...topics.flatMap((topic) => topic.sections.map(({ title: name, href }) => ({ name, href, kind: topic.title }))),
    ...Object.keys(gallery).map((name) => ({ name: title(name), href: "/examples/" + name + "/", kind: "Example" })),
  ]
  let query = $state("")
  function normalize(value: string) {
    return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  }
  let term = $derived(normalize(query.trim()))
  let results = $derived(items.filter((item) => normalize(item.name).includes(term)).slice(0, 8))
  let active = $state(false)
  function navigate(event: KeyboardEvent & { currentTarget: HTMLElement }) {
    const form = event.currentTarget.closest("form")!
    const input = form.querySelector("input")!
    if (event.key === "Escape") {
      active = false
      input.focus()
      return
    }
    if (!active || !term || !["ArrowDown", "ArrowUp"].includes(event.key)) return
    const controls = [input, ...form.querySelectorAll("a")]
    const index = controls.findIndex((control) => control === event.target)
    event.preventDefault()
    controls[(index + (event.key === "ArrowDown" ? 1 : -1) + controls.length) % controls.length].focus()
  }
</script>

<form
  role="search"
  onsubmit={(event) => {
    event.preventDefault()
    event.currentTarget.querySelector("a")?.click()
  }}
  onfocusin={() => (active = true)}
  onfocusout={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) active = false
  }}
>
  <input
    aria-label="Search guides, API and examples"
    onkeydown={navigate}
    type="search"
    placeholder="Search…"
    bind:value={query}
    oninput={() => (active = true)}
  />
  {#if active && term}
    <div class="results">
      {#each results as item (item.href)}
        <a onkeydown={navigate} href={item.href} onclick={() => (active = false)}>
          {item.name}<small>{item.kind}</small>
        </a>
      {:else}
        <p role="status">No matching names.</p>
      {/each}
    </div>
  {/if}
</form>

<style>
  form {
    position: relative;
  }
  input {
    margin: 0;
    max-inline-size: 12rem;
    border-color: var(--border);
  }
  .results {
    position: absolute;
    inset-block-start: 100%;
    inset-inline-end: 0;
    z-index: 2;
    min-inline-size: 15rem;
    max-block-size: 60vh;
    overflow: auto;
    background: var(--surface);
    box-shadow: 0 6px 18px var(--shadow);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .results a {
    display: flex;
    justify-content: space-between;
    padding-inline: 0.75rem;
  }
  .results :is(a:hover, a:focus) {
    background: var(--tint);
    outline-offset: -3px;
  }
  p {
    padding-inline: 0.75rem;
  }
  @media (width < 38rem), (scripting: none) {
    form {
      display: none;
    }
  }
</style>
