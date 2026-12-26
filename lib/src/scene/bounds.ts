import { apply, type Affine, type Rect } from "../geometry/index.js"

export function bounds(x1: number, y1: number, x2: number, y2: number): Rect {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }
}
export function union(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b
  if (!b) return a
  return bounds(
    Math.min(a.x, b.x),
    Math.min(a.y, b.y),
    Math.max(a.x + a.width, b.x + b.width),
    Math.max(a.y + a.height, b.y + b.height),
  )
}

export function project(map: Affine, { x, y, width, height }: Rect): Rect {
  const origin = apply(map, { x, y })
  const [a, b, c, d] = map
  return {
    x: origin.x + Math.min(0, a * width) + Math.min(0, c * height),
    y: origin.y + Math.min(0, b * width) + Math.min(0, d * height),
    width: Math.abs(a * width) + Math.abs(c * height),
    height: Math.abs(b * width) + Math.abs(d * height),
  }
}
