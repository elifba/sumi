<script lang="ts">
  import { page } from "$app/state"
  import topics from "./topics.json"
</script>

<nav aria-label="Guides">
  <a href="/docs/">Docs</a>
  {#each topics as topic (topic.href)}
    <a href={topic.href} aria-current={page.url.pathname === topic.href ? "page" : undefined}>{topic.title}</a>
  {/each}
</nav>

<style>
  nav {
    gap: 0 1.4rem;
    border-block-end: 1px solid var(--divider);
  }
  nav a {
    display: inline-flex;
    align-items: center;
    min-block-size: 44px;
    font-weight: 600;
  }
  a[aria-current] {
    box-shadow: inset 0 -3px var(--accent);
  }
  a:active {
    color: var(--ink);
  }
</style>
