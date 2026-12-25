<script lang="ts">
  import topics from "#lib/topics.json"
  import { gallery } from "#lib/gallery.ts"
  import { title } from "#lib/title.ts"
  import { reference } from "#lib/reference.ts"
  import { Footer, Icon, Search, Theme } from "@elifba/alef-ui"
  import { page } from "$app/state"
  import "@elifba/alef-ui/theme.css"
  import "#lib/site.css"
  import Logo, { setLogo } from "#lib/logo.svelte"
  import { goto } from "$app/navigation"

  const searchItems = [
    ...topics.map(({ title: name, href }) => ({ name, href, kind: "Guide" })),
    ...reference.map(({ name }) => ({ name, href: "/api/#" + name, kind: "API" })),
    ...topics.flatMap((topic) => topic.sections.map(({ title: name, href }) => ({ name, href, kind: topic.title }))),
    ...Object.keys(gallery).map((name) => ({ name: title(name), href: "/examples/" + name + "/", kind: "Example" })),
  ]

  let replay = $state(0)
  setLogo({
    get replay() {
      return replay
    },
  })
  function home(event: MouseEvent) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if (page.url.pathname !== "/") return
    event.preventDefault()
    if (event.detail === 3) void goto("/examples/")
    else replay++
  }
  let { children } = $props()
</script>

<svelte:head>
  <link rel="describedby" href="/llms.txt" />
  {#if page.url.pathname.startsWith("/docs/") || ["/geometry/", "/api/"].includes(page.url.pathname)}
    <link rel="alternate" type="text/markdown" href={page.url.pathname + "index.md"} />
  {/if}
</svelte:head>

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
      {#key replay}<Logo />{/key}
    </a>
    <Search items={searchItems} label="Search guides, API and examples" />
    <a
      href="/docs/"
      aria-current={page.url.pathname.startsWith("/docs/") || page.url.pathname === "/geometry/"
        ? "location"
        : undefined}
    >
      Docs
    </a>
    <a href="/examples/" aria-current={page.url.pathname.startsWith("/examples/") ? "location" : undefined}>Examples</a>
    <a href="/api/" aria-current={page.url.pathname === "/api/" ? "page" : undefined}>API</a>
    <a class="icon" href="https://github.com/elifba/sumi" aria-label="Sumi on GitHub" title="Sumi on GitHub">
      <Icon name="github" />
    </a>
    <Theme />
  </nav>
</header>
<main id="main">
  {@render children()}
</main>
{#if !page.params.name}
  <Footer />
{/if}
