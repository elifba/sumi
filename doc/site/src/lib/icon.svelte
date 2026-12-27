<script lang="ts">
  const paths = {
    parameters:
      "M3 6h4m4 0h10M3 12h10m4 0h4M3 18h6m4 0h8M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0m6 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0m-4 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
    source: "m6 7-5 5 5 5m12-10 5 5-5 5M14 4l-4 16",
    run: "M6 4v16l13-8Z",
    docs: "M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2ZM22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7Z",
  }
  type Name = keyof typeof paths | "preview" | "svgx"
  let { name }: { name: Name } = $props()
</script>

<svg
  width="20"
  height="20"
  viewBox="0 0 24 24"
  fill={name === "run" ? "currentColor" : "none"}
  stroke="currentColor"
  stroke-width={name === "preview" || name === "svgx" ? "2.3" : "1.8"}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#if name === "preview"}
    <rect x="3" y="3" width="18" height="18" rx="2.5" />
    <circle cx="8" cy="8" r="1" fill="currentColor" />
    <path d="m4 18 5-6 3 3 4-6 5 7" />
  {:else if name === "svgx"}
    <use href="/examples/logo.svg#curve" transform="translate(2 2) scale(.333)" stroke-width="7" />
    <use href="/examples/logo.svg#curve" transform="translate(22 2) scale(-.333 .333)" stroke-width="7" opacity=".48" />
  {:else}
    <path d={paths[name]} />
  {/if}
</svg>
