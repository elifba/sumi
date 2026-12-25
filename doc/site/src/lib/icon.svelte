<script lang="ts">
  const paths = {
    parameters:
      "M3 6h4m4 0h10M3 12h10m4 0h4M3 18h6m4 0h8M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0m6 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0m-4 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
    source: "m6 7-5 5 5 5m12-10 5 5-5 5M14 4l-4 16",
    run: "M6 4v16l13-8Z",
  }
  let { name }: { name: keyof typeof paths } = $props()
</script>

<svg
  width="20"
  height="20"
  viewBox="0 0 24 24"
  fill={name === "run" ? "currentColor" : "none"}
  stroke="currentColor"
  stroke-width="1.8"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  <path d={paths[name]} />
</svg>
