import { hypot } from "../math/finite.js"
import * as M from "../math/index.js"
import { apply, identity, type Affine } from "./affine.js"
import {
  arcAxes,
  arcExtrema,
  arcRadians,
  asCubic,
  measure,
  curvePoint,
  extrema,
  type Arc,
  type Bezier,
  type Cubic,
  type Leaf,
} from "./curve.js"
import { distance, lerp, project, type Line, type Point } from "./linear.js"
import { curvePieces, normals, velocity } from "./projection.js"
import { product } from "../math/polynomial.js"

export type PathCurve = Bezier | Arc | null
export type PathEdge = Line & { readonly curve: PathCurve }

export function position({ x, y }: Point): Point {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError("Expected finite coordinates.")
  return Object.freeze({ x, y })
}

export function same(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y
}

export function copyCurve(curve: PathCurve): PathCurve {
  if (curve === null) return null
  switch (curve.kind) {
    case "cubic":
      return Object.freeze({ kind: "cubic", first: position(curve.first), last: position(curve.last) })
    case "quadratic":
      return Object.freeze({ kind: "quadratic", control: position(curve.control) })
    case "arc": {
      const { rx, ry, angle, large, sweep } = curve
      if (
        ![rx, ry, angle].every(Number.isFinite) ||
        rx <= 0 ||
        ry <= 0 ||
        typeof large !== "boolean" ||
        typeof sweep !== "boolean"
      )
        throw new RangeError("Invalid elliptical arc.")
      return Object.freeze({ kind: "arc", rx, ry, angle, large, sweep })
    }
    default:
      throw new TypeError("Invalid path curve.")
  }
}

function measuredCurve({ from, to, curve }: PathEdge): Cubic | Arc | null {
  return curve?.kind === "quadratic" ? asCubic(from, to, curve) : curve
}

export function pointAt(edge: PathEdge, t: number): Point {
  const c = edge.curve
  if (t === 0) return edge.from
  if (t === 1) return edge.to
  return position(c ? curvePoint(edge.from, edge.to, c, t) : lerp(edge.from, edge.to, t))
}

export function divide(edge: PathEdge, t: number): [PathCurve, Point, PathCurve] {
  const { from, to, curve } = edge
  if (!curve) return [null, lerp(from, to, t), null]
  if (curve.kind === "arc") {
    const { u, v, span } = arcAxes(from, to, curve)
    const part = (fraction: number): Arc => ({
      ...curve,
      rx: hypot(u.x, u.y),
      ry: hypot(v.x, v.y),
      large: Math.abs(span) * fraction > Math.PI,
    })
    return [part(t), pointAt(edge, t), part(1 - t)]
  }
  if (curve.kind === "quadratic") {
    const a = lerp(from, curve.control, t),
      b = lerp(curve.control, to, t)
    return [{ kind: "quadratic", control: a }, lerp(a, b, t), { kind: "quadratic", control: b }]
  }
  const first = lerp(from, curve.first, t),
    mid = lerp(curve.first, curve.last, t),
    last = lerp(curve.last, to, t)
  const a = lerp(first, mid, t),
    b = lerp(mid, last, t)
  return [{ kind: "cubic", first, last: a }, lerp(a, b, t), { kind: "cubic", first: b, last }]
}

export function edgeLength(edge: PathEdge, error: number, leaf?: Leaf): number | null {
  const { from, to, curve } = edge
  if (!curve) return distance(from, to)
  if (curve.kind === "arc" && curve.rx === curve.ry) {
    const { span, u } = arcAxes(from, to, curve)
    return Math.abs(span) * hypot(u.x, u.y)
  }
  return measure(from, to, curve, error, identity, undefined, leaf)
}

function delta(a: Point, b: Point) {
  return { x: b.x - a.x, y: b.y - a.y }
}

export function direction(edge: PathEdge, t: number): Point {
  const { from, to } = edge
  const c = measuredCurve(edge)
  if (c?.kind === "arc") {
    const { start, span, u, v } = arcRadians(from, to, c)
    const a = start + t * span,
      s = -Math.sin(a) * Math.sign(span),
      k = Math.cos(a) * Math.sign(span)
    return { x: u.x * s + v.x * k, y: u.y * s + v.y * k }
  }
  if (!c) return delta(from, to)
  const a = delta(from, c.first),
    b = delta(c.first, c.last),
    d = delta(c.last, to)
  if (t === 0 || t === 1) {
    const sequence = t === 0 ? [a, b, d] : [d, b, a]
    return sequence.find((p) => p.x || p.y) ?? a
  }
  const left = lerp(a, b, t),
    right = lerp(b, d, t)
  const v = lerp(left, right, t)
  const error = 64 * Number.EPSILON * Math.max(hypot(a.x, a.y), hypot(b.x, b.y), hypot(d.x, d.y))
  if (hypot(v.x, v.y) > error) return v
  // At a stationary inflection both one-sided tangents agree. At a cusp they do not.
  return distance(left, right) <= error ? a : { x: 0, y: 0 }
}

// A root at a piece boundary can drift a few ulps into either piece.
function boundary(t: number): number {
  const error = 32 * Number.EPSILON
  return t <= error ? 0 : t >= 1 - error ? 1 : t
}

export function extremes(edge: PathEdge, key: "x" | "y"): number[] | null {
  const { from, to } = edge,
    c = measuredCurve(edge)
  const a = from[key],
    b = to[key]
  const scale = Math.max(
    32 * distance(from, to),
    2 * Math.abs(from.x),
    2 * Math.abs(from.y),
    2 * Math.abs(to.x),
    2 * Math.abs(to.y),
  )
  if (!c) return Math.abs(a - b) <= Number.EPSILON * scale ? null : [0, 1]
  if (c.kind === "cubic") {
    const tolerance =
      Number.EPSILON *
      Math.max(
        scale,
        32 * distance(from, c.first),
        32 * distance(from, c.last),
        2 * Math.abs(c.first.x),
        2 * Math.abs(c.first.y),
        2 * Math.abs(c.last.x),
        2 * Math.abs(c.last.y),
      )
    if (Math.max(Math.abs(a - b), Math.abs(a - c.first[key]), Math.abs(a - c.last[key])) <= tolerance) return null
    return [0, ...extrema(a, c.first[key], c.last[key], b).filter((t) => boundary(t) === t), 1]
  }
  return [0, ...arcExtrema(arcRadians(from, to, c), key), 1]
}

export function projections(edge: PathEdge): number[] | null {
  const p = { x: 0, y: 0 }
  const { from, to } = edge,
    c = measuredCurve(edge)
  if (!c) return same(from, to) ? null : [M.clamp(project(edge, p), 0, 1)]
  if (c.kind === "cubic" && same(from, to) && same(from, c.first) && same(from, c.last)) return null
  if (c.kind === "arc" && c.rx === c.ry) {
    const { center, u } = arcAxes(from, to, c)
    if (distance(center, p) <= 16 * Number.EPSILON * hypot(u.x, u.y)) return null
  }
  const pieces = curvePieces(from, to, c, identity)
  const result = new Set<number>()
  for (const [i, { x, y, weight }] of pieces.entries()) {
    const k = Math.sqrt(weight[2] ?? 0)
    for (const t of normals(x, velocity(x, weight), product(y, velocity(y, weight)))) {
      // The elliptic pieces use tan(angle/2), while the public parameter is linear in angle.
      const fraction = k && t > 0 && t < 1 ? Math.atan(k * t) / Math.atan(k) : t
      result.add((i + boundary(fraction)) / pieces.length)
    }
  }
  return [...result]
}

export function mapCurve(curve: PathCurve, map: Affine): PathCurve {
  if (!curve) return null
  if (curve.kind === "quadratic") return { kind: curve.kind, control: apply(map, curve.control) }
  if (curve.kind === "cubic") return { kind: curve.kind, first: apply(map, curve.first), last: apply(map, curve.last) }
  const [a, b, c, d] = map,
    det = a * d - b * c
  if (!det) throw new RangeError("A singular transform cannot preserve an arc.")
  if (a === 1 && b === 0 && c === 0 && d === 1) return curve
  // Principal axes of the mapped ellipse. The determinant also selects the sweep after reflection.
  const cos = M.cos(curve.angle),
    sin = M.sin(curve.angle)
  const x = curve.rx * (a * cos + c * sin),
    y = curve.rx * (b * cos + d * sin)
  const u = curve.ry * (c * cos - a * sin),
    v = curve.ry * (d * cos - b * sin)
  const xx = x * x + u * u,
    yy = y * y + v * v,
    xy = x * y + u * v
  const rx = Math.sqrt((xx + yy + hypot(xx - yy, 2 * xy)) / 2)
  const circle = xx === yy && xy === 0
  const ry = circle ? rx : (Math.abs(det) * curve.rx * curve.ry) / rx
  const angle = circle ? 0 : M.atan2(2 * xy, xx - yy) / 2
  return { ...curve, rx, ry, angle, sweep: det < 0 ? !curve.sweep : curve.sweep }
}
