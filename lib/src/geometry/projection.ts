import { arcRadians, asCubic, type Arc, type ArcFrame, type Bezier } from "./curve.js"
import { apply, type Affine } from "./affine.js"
import type { Ellipse, Point } from "./index.js"
import { derivative, product, samples } from "../math/polynomial.js"

// Coordinates are polynomials in ascending powers of t, divided by the same positive weight.
export type Piece = { x: number[]; y: number[]; weight: number[] }

function elliptic({ center, u, v, start, span, p }: ArcFrame & { center: Point; p?: Point }): Piece[] {
  // Keep the tangent of the half-angle bounded by one on each quarter turn.
  const count = Math.ceil(Math.abs(span) / (Math.PI / 2))
  const step = span / count
  const k = Math.tan(step / 2)
  return Array.from({ length: count }, (_, i) => {
    const angle = start + i * step
    const cos = Math.cos(angle),
      sin = Math.sin(angle)
    function axis(key: "x" | "y") {
      const a = u[key] * cos + v[key] * sin
      const b = v[key] * cos - u[key] * sin
      // On a short arc, adding the radius to a distant center can erase the entire chord.
      if (count === 1 && p) return [p[key], 2 * k * b, k * k * (p[key] - 2 * a)]
      return [center[key] + a, 2 * k * b, k * k * (center[key] - a)]
    }
    return { x: axis("x"), y: axis("y"), weight: [1, 0, k * k] }
  })
}

export function ellipsePieces({ center, rx, ry }: Ellipse, map: Affine): Piece[] {
  const [a, b, c, d] = map
  return elliptic({
    center: apply(map, center),
    u: { x: a * rx, y: b * rx },
    v: { x: c * ry, y: d * ry },
    start: 0,
    span: 2 * Math.PI,
  })
}

export function curvePieces(from: Point, to: Point, curve: Bezier | Arc, map: Affine): Piece[] {
  if (curve.kind === "arc") return elliptic(arcRadians(from, to, curve, map))
  curve = asCubic(from, to, curve)
  const a = apply(map, from),
    b = apply(map, curve.first),
    c = apply(map, curve.last),
    d = apply(map, to)
  function axis(key: "x" | "y") {
    const first = b[key] - a[key],
      middle = c[key] - b[key],
      last = d[key] - c[key]
    return [a[key], 3 * first, 3 * (middle - first), first - 2 * middle + last]
  }
  return [{ x: axis("x"), y: axis("y"), weight: [1] }]
}

export function velocity(p: number[], weight: number[]) {
  const correction = product(p, derivative(weight))
  return product(derivative(p), weight).map((c, i) => c - (correction[i] ?? 0))
}

export function normals(x: number[], dx: number[], vertical: number[]) {
  return samples(product(x, dx).map((c, i) => c + (vertical[i] ?? 0)))
}
