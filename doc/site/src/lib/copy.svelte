<script lang="ts">
  import Icon from "./icon.svelte"
  let { source }: { source: string } = $props()
  let status = $state("")
  async function copy() {
    try {
      await navigator.clipboard.writeText(source)
      status = "Copied"
    } catch {
      const text = document.createElement("textarea")
      text.value = source
      text.style.position = "fixed"
      text.style.opacity = "0"
      const previous = document.activeElement
      document.body.append(text)
      text.select()
      status = document.execCommand("copy") ? "Copied" : "Select the code to copy it"
      text.remove()
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    }
  }
</script>

<button
  type="button"
  class="icon"
  onclick={copy}
  onblur={() => (status = "")}
  aria-live="polite"
  title={status || "Copy code"}
  aria-label={status || "Copy code"}
>
  <Icon name={status === "Copied" ? "done" : "copy"} />
</button>

<style>
  @media (scripting: none) {
    button {
      display: none;
    }
  }
</style>
