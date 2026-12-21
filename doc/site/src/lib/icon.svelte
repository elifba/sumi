<script lang="ts">
  const paths = {
    open: "M14 4h6v6m0-6L10 14m0-10H4v16h16v-6",
    download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
    copy: "M9 9h11v12H9zM5 15H3V3h11v2",
    done: "m4 12 5 5L20 6",
    reset: "M4 4v6h6M4 10a8 8 0 1 1 1 7",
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
