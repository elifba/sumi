<script lang="ts">
  import { page } from "$app/state"
  import Icon from "./icon.svelte"
  import topics from "./topics.json"
</script>

<nav aria-label="Guides">
  <a class="icon" href="/docs/" aria-label="Docs" title="Docs">
    <Icon name="docs" />
  </a>
  {#each topics as topic (topic.href)}
    <a href={topic.href} aria-current={page.url.pathname === topic.href ? "page" : undefined}>{topic.title}</a>
  {/each}
</nav>

<style>
  nav {
    gap: 0 1.4rem;
    border-block-end: 1px solid var(--divider);

    a {
      display: inline flex;
      align-items: center;
      min-block-size: 44px;
      font-weight: 600;

      &.icon {
        justify-content: center;
        margin-inline: -0.75rem -0.5rem;
      }

      &[aria-current] {
        box-shadow: inset 0 -3px var(--accent);
      }

      &:active {
        color: var(--ink);
      }
    }
  }
</style>
