<script lang="ts">
  import { theme, type Pair } from "./theme"
  let { images, alt = "" }: { images: Pair; alt?: string } = $props()
</script>

<picture>
  <source
    srcset={images.dark}
    media={$theme === undefined ? "(prefers-color-scheme: dark)" : $theme === "dark" ? "all" : "not all"}
  />
  <img loading={alt ? "eager" : "lazy"} src={images.light} {alt} />
</picture>

<style>
  picture,
  img {
    display: block;
    inline-size: 100%;
    block-size: 100%;
  }
  img {
    object-fit: contain;
  }
</style>
