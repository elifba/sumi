import type { SceneNode } from "./measure.js"

export function matches(selector: string): (node: SceneNode) => boolean {
  if (/^\.[\w-]+$/.test(selector)) return (node) => node.class?.split(/\s+/).includes(selector.slice(1)) ?? false
  if (/^#[\p{L}\p{N}\p{M}_.\u00B7*-]+$/u.test(selector)) {
    const pattern = selector.slice(1)
    if (!pattern.includes("*")) return (node) => node.id === pattern
    const parts = pattern.split(/\*+/)
    const first = parts.shift() ?? ""
    const last = parts.pop() ?? ""
    return ({ id }) => {
      if (!id?.startsWith(first) || !id.endsWith(last)) return false
      let start = first.length
      for (const part of parts) {
        const index = id.indexOf(part, start)
        if (index < 0) return false
        start = index + part.length
      }
      return start <= id.length - last.length
    }
  }
  if (/^(?:#[\p{L}\p{N}\p{M}_.\u00B7-]+)?(?:\/#?[\p{L}\p{N}\p{M}_.\u00B7-]+(?:\[\d+\])?)+$/u.test(selector))
    return (node) => node.stableKey === selector
  throw new TypeError("Invalid selector.")
}
