<script lang="ts">
  import Search from "#lib/search.svelte"
  import Icon from "#lib/icon.svelte"
  import { Theme } from "@roktas/alef-ui"
  import { page } from "$app/state"
  import "@roktas/alef-ui/theme.css"
  import "#lib/site.css"
  import Logo, { setLogo } from "#lib/logo.svelte"
  import { goto } from "$app/navigation"
  import { onDestroy } from "svelte"
  let replay = $state(0)
  let clicks = 0
  let timer: ReturnType<typeof setTimeout>
  setLogo({
    get replay() {
      return replay
    },
    restart: () => replay++,
  })
  function home(event: MouseEvent) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    clearTimeout(timer)
    clicks++
    timer = setTimeout(() => {
      if (clicks >= 3) void goto("/examples/")
      else if (clicks === 2 || page.url.pathname === "/") replay++
      else void goto("/")
      clicks = 0
    }, 400)
  }
  onDestroy(() => clearTimeout(timer))
  function shortcut(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey || !(event.target instanceof HTMLElement)) return
    if (event.key === "Escape" && event.target.matches("input[type=search]")) event.target.blur()
    if (event.key !== "/" || event.target.matches("input,textarea,select") || event.target.isContentEditable) return
    const search = document.querySelector<HTMLInputElement>("input[type=search]")
    if (search?.offsetWidth) {
      event.preventDefault()
      search.focus()
    }
  }
  let { children } = $props()
</script>

<svelte:window onkeydown={shortcut} />
<a class="skip" href="#main">Skip to content</a>
<header>
  <nav aria-label="Main">
    <a
      class="home"
      href="/"
      aria-label="Sumi home"
      title={page.url.pathname === "/" ? "Replay logo animation" : "Home"}
      data-replay={replay > 0 || undefined}
      onclick={home}
    >
      {#key replay}<Logo compact />{/key}
    </a>
    {#if page.url.pathname !== "/dsl/"}
      <Search />
    {/if}
    <a href="/examples/" aria-current={page.url.pathname.startsWith("/examples/") ? "location" : undefined}>Examples</a>
    <a href="/dsl/" aria-current={page.url.pathname === "/dsl/" ? "page" : undefined}>DSL</a>
    <a class="icon" href="https://github.com/roktas/sumi" aria-label="Sumi on GitHub" title="Sumi on GitHub">
      <Icon name="github" />
    </a>
    <Theme />
  </nav>
</header>
<main id="main">
  {@render children()}
</main>
{#if !page.params.name}
  <footer>
    <small>An <a href="https://alef.tr">ALEF</a> Project</small>
  </footer>
{/if}
