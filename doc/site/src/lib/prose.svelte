<script lang="ts">
  type Part =
    | { kind: "text"; text: string }
    | { kind: "code"; text: string }
    | { kind: "strong"; text: string }
    | { kind: "link"; label: string; href: string }

  let { text }: { text: string } = $props()

  function parseInline(input: string): Part[] {
    const parts: Part[] = []
    const pattern = /\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`/g
    let last = 0
    for (const match of input.matchAll(pattern)) {
      const start = match.index
      if (start > last) parts.push({ kind: "text", text: input.slice(last, start) })
      if (match[1] !== undefined && match[2] !== undefined) {
        parts.push({ kind: "link", label: match[1], href: match[2] })
      } else if (match[3] !== undefined) {
        parts.push({ kind: "strong", text: match[3] })
      } else if (match[4] !== undefined) {
        parts.push({ kind: "code", text: match[4] })
      }
      last = start + match[0].length
    }
    if (last < input.length) parts.push({ kind: "text", text: input.slice(last) })
    return parts
  }

  let parts = $derived(parseInline(text))
</script>

{#each parts as part, i (i)}
  {#if part.kind === "code"}
    <code>{part.text}</code>
  {:else if part.kind === "strong"}
    <strong>{part.text}</strong>
  {:else if part.kind === "link"}
    <a href={part.href}>
      {#each parseInline(part.label) as inner, j (j)}
        {#if inner.kind === "code"}
          <code>{inner.text}</code>
        {:else if inner.kind === "text" || inner.kind === "strong"}
          {inner.text}
        {/if}
      {/each}
    </a>
  {:else}
    {part.text}
  {/if}
{/each}
