<script lang="ts">
  import Icon from "./icon.svelte"

  type Part =
    | { kind: "text"; text: string }
    | { kind: "code"; text: string }
    | { kind: "strong"; text: string }
    | { kind: "link"; label: string; href: string }

  const controls = {
    Parameters: "parameters",
    Run: "run",
    SVGX: "source",
  } as const

  type ControlName = keyof typeof controls

  function controlIcon(label: string) {
    return Object.hasOwn(controls, label) ? controls[label as ControlName] : undefined
  }

  let { text }: { text: string } = $props()

  function parseInline(input: string): Part[] {
    const parts: Part[] = []
    const pattern = /`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*/g
    let last = 0
    for (const match of input.matchAll(pattern)) {
      const start = match.index
      if (start > last) parts.push({ kind: "text", text: input.slice(last, start) })
      if (match[1] !== undefined) {
        parts.push({ kind: "code", text: match[1] })
      } else if (match[2] !== undefined && match[3] !== undefined) {
        parts.push({ kind: "link", label: match[2], href: match[3] })
      } else if (match[4] !== undefined) {
        parts.push({ kind: "strong", text: match[4] })
      }
      last = start + match[0].length
    }
    if (last < input.length) parts.push({ kind: "text", text: input.slice(last) })
    return parts
  }

  let parts = $derived(parseInline(text))
</script>

{#snippet strong(label: string)}
  {@const icon = controlIcon(label)}
  {#if icon}
    <strong class="control"><Icon name={icon} />{label}</strong>
  {:else}
    <strong>{label}</strong>
  {/if}
{/snippet}

{#each parts as part, i (i)}
  {#if part.kind === "code"}
    <code>{part.text}</code>
  {:else if part.kind === "strong"}
    {@render strong(part.text)}
  {:else if part.kind === "link"}
    <a href={part.href}>
      {#each parseInline(part.label) as inner, j (j)}
        {#if inner.kind === "code"}
          <code>{inner.text}</code>
        {:else if inner.kind === "strong"}
          {@render strong(inner.text)}
        {:else if inner.kind === "text"}
          {inner.text}
        {/if}
      {/each}
    </a>
  {:else}
    {part.text}
  {/if}
{/each}

<style>
  .control {
    white-space: nowrap;

    & > :global(svg) {
      block-size: 1.65cap;
      inline-size: auto;
      margin-inline-end: 0.3em;
      vertical-align: -0.28cap;
      color: var(--accent);
    }
  }
</style>
