<script lang="ts">
  import type { Token } from "./highlight"
  let { tokens }: { tokens: Token[] } = $props()
</script>

<code>
  {#each tokens as token, i (i)}<span class={token.style}>{token.text}</span>{/each}
</code>

<style>
  code {
    font: inherit;
    color: var(--ink);
  }
  .tok-keyword,
  .tok-operator,
  .tok-typeName {
    color: light-dark(#a5244b, #ff95af);
  }
  .tok-number,
  .tok-propertyName,
  .tok-attributeName {
    color: light-dark(#095da6, #92caff);
  }
  .tok-string,
  .tok-string2 {
    color: light-dark(#005b59, #90d9c4);
  }
  .tok-tagName,
  .tok-variableName,
  .tok-definition {
    color: var(--accent);
  }
  .tok-comment {
    color: var(--muted);
  }
</style>
