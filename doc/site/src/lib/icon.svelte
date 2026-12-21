<script lang="ts">
  const paths = {
    github:
      "M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22",
    open: "M14 4h6v6m0-6L10 14m0-10H4v16h16v-6",
    expand: "m5 9 7 7 7-7",
    download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
    copy: "M9 9h11v12H9zM5 15H3V3h11v2",
    done: "m4 12 5 5L20 6",
    reset: "M4 4v6h6M4 10a8 8 0 1 1 1 7",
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
