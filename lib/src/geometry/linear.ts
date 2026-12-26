import * as M from "../math/index.js"
import { finite, hypot } from "../math/finite.js"
import { place, type Point } from "./point.js"
export { place, type Point } from "./point.js"
export type Vec = Readonly<{ x: number; y: number }>
/** Displacement in length units and clockwise degrees. */
export type Polar = Readonly<{ length: number; angle: number }>
/** Finite, directed line between two points. */
export type Line = Readonly<{ from: Point; to: Point }>
/** Infinite line through an origin in the given direction. */
export type Equation = Readonly<{ origin: Point; direction: Vec }>
export type Rect = Readonly<Point & { width: number; height: number }>
export type Polygon = Readonly<{ points: readonly Point[]; closed: true }>
export type Polyline = Readonly<{ points: readonly Point[]; closed: false }>
export type Parallelogram = Readonly<{ points: readonly [Point, Point, Point, Point]; closed: true }>

export function distance(a: Point, b: Point): number {
  return hypot(a.x - b.x, a.y - b.y)
}

export function lerp(a: Point, b: Point, t: number): Point {
  return { x: M.lerp(a.x, b.x, t), y: M.lerp(a.y, b.y, t) }
}

export function midpoint(a: Point, b: Point): Point {
  return lerp(a, b, 0.5)
}

export function round(p: Point, digits: number): Point {
  return { x: M.round(p.x, digits), y: M.round(p.y, digits) }
}

export function snap(p: Point, step: number | Vec, origin?: Point): Point {
  return {
    x: M.snap(p.x, typeof step === "number" ? step : step.x, origin?.x),
    y: M.snap(p.y, typeof step === "number" ? step : step.y, origin?.y),
  }
}

export function inset(box: Rect, amount: number): Rect {
  if (![box.x, box.y, box.width, box.height, amount].every(Number.isFinite) || box.width <= 0 || box.height <= 0)
    throw new RangeError("Expected a positive finite rectangle.")
  const width = box.width - 2 * amount,
    height = box.height - 2 * amount
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
    throw new RangeError("Inset leaves no positive rectangle.")
  return Object.freeze({ ...place(box, amount, amount), width, height })
}

export function anchors(box: Rect) {
  const { width, height } = inset(box, 0)
  return {
    topLeft: place(box, 0, 0),
    topRight: place(box, width, 0),
    bottomRight: place(box, width, height),
    bottomLeft: place(box, 0, height),
    center: place(box, width / 2, height / 2),
  }
}

export function vec({ length, angle: bearing }: Polar): Vec {
  if (!Number.isFinite(length) || length < 0 || !Number.isFinite(bearing))
    throw new RangeError("Expected a nonnegative length and a finite angle.")
  return Object.freeze({ x: M.cos(bearing) * length, y: M.sin(bearing) * length })
}

export function line(from: Point, span: Polar): Line {
  const { x, y } = vec(span)
  return Object.freeze({ from, to: place(from, x, y) })
}

function direction({ x, y }: Vec) {
  const length = hypot(x, y)
  if (!length) throw new RangeError("Undefined line direction.")
  return { x: x / length, y: y / length, length }
}

export function equation({ from, to }: Line): Equation {
  const { x, y } = direction({ x: to.x - from.x, y: to.y - from.y })
  return { origin: from, direction: { x, y } }
}

export function polar({ from, to }: Line): Polar {
  const { x, y, length } = direction({ x: to.x - from.x, y: to.y - from.y })
  return { length, angle: M.atan2(y, x) }
}

export function dot(a: Vec, b: Vec) {
  return finite(a.x * b.x + a.y * b.y)
}

export function cross(a: Vec, b: Vec) {
  return finite(a.x * b.y - a.y * b.x)
}

export function angle(from: Vec, to: Vec): number {
  const a = direction(from),
    b = direction(to)
  return M.atan2(cross(a, b), dot(a, b))
}

export function project({ from, to }: Line, p: Point): number {
  const x = to.x - from.x,
    y = to.y - from.y
  const scale = Math.max(Math.abs(x), Math.abs(y))
  if (!scale || !Number.isFinite(scale)) throw new RangeError("Undefined line direction.")
  const u = { x: x / scale, y: y / scale }
  const t = dot({ x: (p.x - from.x) / scale, y: (p.y - from.y) / scale }, u) / dot(u, u)
  if (!Number.isFinite(t)) throw new RangeError("Invalid projection.")
  return t
}

export function closest(edge: Line, p: Point): Point {
  const t = project(edge, p)
  return t <= 0 ? edge.from : t >= 1 ? edge.to : lerp(edge.from, edge.to, t)
}

// On unit directions this determinant is the sine of the angle between the carriers.
const parallel = 32 * Number.EPSILON

export function intersect(a: Equation, b: Equation): Point | null {
  const u = direction(a.direction),
    v = direction(b.direction)
  const delta = { x: b.origin.x - a.origin.x, y: b.origin.y - a.origin.y }
  if (!Number.isFinite(delta.x) || !Number.isFinite(delta.y)) throw new RangeError("Invalid carrier origin.")
  const det = cross(u, v)
  if (Math.abs(det) <= parallel) return null
  const t = cross(delta, v) / det
  return place(a.origin, t * u.x, t * u.y)
}

export function parallelogram(origin: Point, base: Polar, side: Polar): Parallelogram {
  const ab = vec(base),
    da = vec(side)
  if (Math.abs(cross(direction(ab), direction(da))) <= parallel) throw new RangeError("Expected two independent sides.")
  const b = place(origin, ab.x, ab.y)
  return { closed: true, points: [origin, b, place(b, -da.x, -da.y), place(origin, -da.x, -da.y)] }
}

export function edges({ points, closed }: Polygon | Polyline): readonly Line[] {
  const first = points[0]
  if (!first || points.length < (closed ? 3 : 2)) throw new RangeError("Too few vertices.")
  const lines: Line[] = []
  let previous = first
  for (const [i, p] of points.entries()) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new RangeError("Expected finite coordinates.")
    if (i) lines.push({ from: previous, to: p })
    previous = p
  }
  if (closed) lines.push({ from: previous, to: first })
  return lines
}
