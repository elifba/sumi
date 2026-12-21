<script lang="ts" module>
  import { classHighlighter, highlightTree } from "@lezer/highlight"
  import { parser as javascript } from "@lezer/javascript"
  import { parser as xml } from "@lezer/xml"
  const tsx = javascript.configure({ dialect: "ts jsx" })
  function highlight(source: string, svg: boolean) {
    const tokens: { text: string; style: string }[] = []
    let offset = 0
    highlightTree((svg ? xml : tsx).parse(source), classHighlighter, (from, to, style) => {
      if (offset < from) tokens.push({ text: source.slice(offset, from), style: "" })
      tokens.push({ text: source.slice(from, to), style })
      offset = to
    })
    if (offset < source.length) tokens.push({ text: source.slice(offset), style: "" })
    return tokens
  }
</script>

<script lang="ts">
  let { source, svg = false }: { source: string; svg?: boolean } = $props()
  let tokens = $derived(highlight(source, svg))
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
