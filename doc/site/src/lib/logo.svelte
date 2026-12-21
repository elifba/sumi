<script lang="ts" module>
  import { createContext } from "svelte"
  export const [getLogo, setLogo] = createContext<{ readonly replay: number; restart: () => void }>()
</script>

<script lang="ts">
  let { compact = false }: { compact?: boolean } = $props()
</script>

<svg
  class="mark"
  viewBox={compact ? "9 -3 42 66" : "10 -1 40 62"}
  shape-rendering="geometricPrecision"
  fill="none"
  stroke-linecap="round"
  stroke-width={compact ? 4 : 1.5}
  aria-hidden="true"
>
  <use href="/examples/logo.svg#curve" stroke="light-dark(#d3d3d3,#52525b)" transform="translate(60) scale(-1 1)" />
  <use href="/examples/logo.svg#curve" stroke="var(--accent)" />
</svg>
