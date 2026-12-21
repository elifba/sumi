<script lang="ts" module>
  import { createContext } from "svelte"
  export const [getLogo, setLogo] = createContext<{ readonly replay: number }>()
</script>

<svg
  class="mark"
  viewBox="9 -3 42 66"
  shape-rendering="geometricPrecision"
  fill="none"
  stroke-linecap="round"
  stroke-width="4"
  aria-hidden="true"
>
  <use href="/examples/logo.svg#curve" stroke="light-dark(#d3d3d3,#52525b)" transform="translate(60) scale(-1 1)" />
  <use href="/examples/logo.svg#curve" stroke="var(--accent)" />
</svg>
