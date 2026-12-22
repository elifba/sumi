import { readable } from "svelte/store"

export type Pair = { light: string; dark: string }

export function originals(name: string): Pair {
  const base = "/examples/" + name
  return { light: base + ".svg", dark: base + ".dark.svg" }
}

// Alef stores an explicit choice on the root. Without one, follow the system.
export const theme = readable<keyof Pair | undefined>(undefined, (set) => {
  if (typeof document === "undefined") return
  const root = document.documentElement
  const system = matchMedia("(prefers-color-scheme: dark)")
  function update() {
    const value = root.dataset.theme
    set(value === "dark" || value === "light" ? value : system.matches ? "dark" : "light")
  }
  const observer = new MutationObserver(update)
  observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] })
  system.addEventListener("change", update)
  queueMicrotask(update)
  return () => {
    observer.disconnect()
    system.removeEventListener("change", update)
  }
})
