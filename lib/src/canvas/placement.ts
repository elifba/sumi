import { inverse, type Affine } from "../geometry/index.js"
import type { Canvas } from "./index.js"
import { convertUnit } from "./paper.js"

// Keep the sheet identity when a component or exporter creates a new document root.
export const sheets = new WeakMap<object, Canvas>()

export type SceneCanvas = Canvas &
  Readonly<{
    localToMm: Affine
    mmToLocal: Affine
    mmToPDF: Affine
    pdfToMm: Affine
  }>

export function coordinates(canvas: Canvas, localToMm: Affine): SceneCanvas {
  const { trim, bleed, unit, scale } = canvas
  const points = convertUnit(1, "mm", "pt")
  const left = convertUnit((trim.x - bleed.x) / scale, unit, "pt")
  const bottom = convertUnit((bleed.y - trim.y + bleed.height) / scale, unit, "pt")
  const mmToPDF: Affine = [points, 0, 0, -points, left, bottom]
  return Object.freeze({
    ...canvas,
    localToMm: Object.freeze(localToMm),
    mmToLocal: Object.freeze(inverse(localToMm)),
    mmToPDF: Object.freeze(mmToPDF),
    pdfToMm: Object.freeze(inverse(mmToPDF)),
  })
}
