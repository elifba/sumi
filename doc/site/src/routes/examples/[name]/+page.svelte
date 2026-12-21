<script lang="ts">
  import { title } from "#lib/title.ts"
  import Editor from "#lib/editor.svelte"
  import type { PageProps } from "./$types"
  let { data }: PageProps = $props()
</script>

<svelte:head><title>{title(data.name)} · Sumi</title></svelte:head>
{#key data.name}
  <Editor example={data} />
{/key}
