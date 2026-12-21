import type { Point, Rect } from "./index.js"

export type Affine = readonly [number, number, number, number, number, number]
export const identity: Affine = Object.freeze([1, 0, 0, 1, 0, 0])
export function apply([a, b, c, d, e, f]: Affine, { x, y }: Point): Point {
  return { x: a * x + c * y + e, y: b * x + d * y + f }
}

export function compose([a, b, c, d, e, f]: Affine, [u, v, w, z, x, y]: Affine): Affine {
  const product: Affine = [
    a * u + c * v,
    b * u + d * v,
    a * w + c * z,
    b * w + d * z,
    a * x + c * y + e,
    b * x + d * y + f,
  ]
  if (!product.every(Number.isFinite)) throw new RangeError("Invalid transformation.")
  return product
}

export function translate(x: number, y: number): Affine {
  return [1, 0, 0, 1, x, y]
}

// The centered uniform transform for SVG xMidYMid meet.
export function fit(source: Rect, target: Rect): Affine {
  const scale = Math.min(target.width / source.width, target.height / source.height)
  const dx = target.x + (target.width - source.width * scale) / 2 - source.x * scale
  const dy = target.y + (target.height - source.height * scale) / 2 - source.y * scale
  if (
    ![source.width, source.height, target.width, target.height, scale].every((n) => Number.isFinite(n) && n > 0) ||
    !Number.isFinite(dx) ||
    !Number.isFinite(dy)
  )
    throw new RangeError("Invalid rectangle for fitting.")
  return [scale, 0, 0, scale, dx, dy]
}

export function inverse([a, b, c, d, e, f]: Affine): Affine {
  const det = a * d - b * c
  const result: Affine = [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
  if (!Number.isFinite(det) || !result.every(Number.isFinite)) throw new RangeError("Cannot invert transformation.")
  return result
}

export function rotate(angle: number, x = 0, y = 0): Affine {
  const radians = ((angle % 360) * Math.PI) / 180
  const cos = angle % 180 === 90 || angle % 180 === -90 ? 0 : Math.cos(radians)
  const sin = angle % 180 === 0 ? 0 : Math.sin(radians)
  return [cos, sin, -sin, cos, x - x * cos + y * sin, y - x * sin - y * cos]
}
