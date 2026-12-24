import { sheets } from "../canvas/placement.js"
import { authoredRoot, element, imported, isPrologNode, type Document, type ElementNode } from "../core/vnode.js"
import type { Props } from "../core/vocabulary.js"

export { SVG, sheet, type SVGProps, type Dimensions } from "./svg.js"
export { canvasOf, type HostViewport } from "../scene/sheet.js"
export { Hatch, Path } from "./path.js"
export { Repeat } from "./repeat.js"
export { Tile } from "./tile.js"

export function isSVGDocument(value: unknown): value is Document {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length - 1; i++) if (!isPrologNode(value[i], i)) return false
  }
  const root = Array.isArray(value) ? value.at(-1) : value
  return (
    !!root && typeof root === "object" && (sheets.has(authoredRoot(root)) || (root.tag === "svg" && imported.has(root)))
  )
}

export function Layer({
  name,
  locked,
  ...props
}: Props<"g"> & { id: string; name?: string; locked?: boolean }): ElementNode {
  const layer = Object.freeze({ ...(name && { name }), ...(locked && { locked }) })
  return Object.freeze({ ...element("g", props), layer })
}
