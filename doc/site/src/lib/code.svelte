<script lang="ts">
  import type { Token } from "./highlight"
  let { tokens }: { tokens: Token[] } = $props()
</script>

<code class="alef-code">
  {#each tokens as token, i (i)}<span class={token.style}>{token.text}</span>{/each}
</code>

<style>
  code {
    font: inherit;
    color: var(--ink);
  }
</style>
