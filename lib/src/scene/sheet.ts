import { Canvas, convertUnit, type Unit } from "../canvas/index.js"
import { authoredRoot } from "../core/style.js"
import { imported, type ElementNode } from "../core/vnode.js"

// SVG components and interactive renders share the original sheet, including its trim origin.
export const sheets = new WeakMap<object, Canvas>()

export type HostViewport = Readonly<{ width: number; height: number; unit: Unit }>

function dimension(value: unknown, axis: "width" | "height", host?: HostViewport): [number, Unit] {
  if (value === undefined) return host ? [host[axis], host.unit] : [axis === "width" ? 300 : 150, "px"]
  if (typeof value !== "string") throw new TypeError("Invalid SVG length.")
  if (value.endsWith("%")) {
    if (!host) throw new TypeError("A host viewport is required.")
    return [(parseFloat(value) / 100) * host[axis], host.unit]
  }
  const unit = value.slice(-2)
  return [parseFloat(value), unit === "mm" || unit === "cm" || unit === "in" || unit === "pt" ? unit : "px"]
}

export function canvasOf(root: ElementNode, host?: HostViewport): Canvas {
  const canvas = sheets.get(authoredRoot(root))
  if (!canvas && imported.has(root)) {
    const [width, unit] = dimension(root.attrs.width, "width", host)
    const [height, other] = dimension(root.attrs.height, "height", host)
    return Canvas({ width, height: convertUnit(height, other, unit), unit })
  }
  if (!canvas) throw new TypeError("Expected an SVG component.")
  return canvas
}
