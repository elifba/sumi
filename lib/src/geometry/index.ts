import { hypot } from "../math/finite.js"
import { cos, sin, remap } from "../math/index.js"
import { anchors, place, type Line, type Point, type Polygon, type Rect } from "./linear.js"
export * from "./linear.js"
export { path, type Path, type PathNode } from "./path.js"
export { type PathCurve, type PathEdge, type Quadratic } from "./edge.js"
export { contact, type PathLocation, type PathPosition } from "./location.js"
export { apply, compose, fit, inverse, rotate, scale, translate, identity, type Affine } from "./affine.js"
export { arc, curveBounds, curveLength, curvePoint, type Arc, type Bezier } from "./curve.js"
export { pitch } from "./pitch.js"
export type Circle = Readonly<{ center: Point; radius: number }>
export type Ellipse = Readonly<{ center: Point; rx: number; ry: number }>
export type Region = Rect | Polygon | Circle | Ellipse
export type Sweep = readonly Readonly<{ index: number; spans: readonly Line[] }>[]

type Interval = [number, number]

function sections(points: readonly Point[], offset: number): Interval[] {
  const events: { x: number; toggle: number }[] = []
  let previous = points.at(-1)
  for (const point of points) {
    if (!previous) break
    const [a, b] = previous.y < point.y ? [previous, point] : [point, previous]
    previous = point
    if (offset < a.y || offset > b.y || a.y === b.y) continue
    // Keep an interval only if it is inside on both sides of the sweep line.
    if (offset === a.y) events.push({ x: a.x, toggle: 1 })
    else if (offset === b.y) events.push({ x: b.x, toggle: 2 })
    else events.push({ x: remap(offset, a.y, b.y, a.x, b.x), toggle: 3 })
  }
  let inside = 0,
    start = 0
  const spans: Interval[] = []
  for (const { x, toggle } of events.toSorted((a, b) => a.x - b.x)) {
    if (inside === 3 && x > start) spans.push([start, x])
    inside ^= toggle
    start = x
  }
  return spans
}

export function sweep(region: Region, angle: number, step: number, origin?: Point, limit = 1000): Sweep {
  if (!Number.isFinite(angle) || !Number.isFinite(step) || step <= 0 || !Number.isSafeInteger(limit) || limit < 1)
    throw new RangeError("Invalid sweep angle, step or work limit.")
  const dx = cos(angle),
    dy = sin(angle)
  const nx = dx < 0 ? -dy : dy,
    ny = -Math.abs(dx)
  const initial = origin ?? ("center" in region ? region.center : "points" in region ? region.points[0] : region)
  if (!initial) throw new RangeError("Expected a sweep origin.")
  const project = (p: Point): Point => {
    const x = p.x - initial.x,
      y = p.y - initial.y
    return { x: x * dx + y * dy, y: x * nx + y * ny }
  }
  let low = Infinity,
    high = -Infinity
  let intervals: (offset: number) => Interval[]
  if ("center" in region) {
    const rx = "radius" in region ? region.radius : region.rx,
      ry = "radius" in region ? region.radius : region.ry
    if (!(rx > 0 && ry > 0) || !Number.isFinite(rx) || !Number.isFinite(ry))
      throw new RangeError("Expected positive radii.")
    const center = project(region.center)
    const radius = rx === ry ? rx : hypot(nx * rx, ny * ry)
    low = center.y - radius
    high = center.y + radius
    intervals = (offset) => {
      const t = (offset - center.y) / radius
      if (Math.abs(t) >= 1) return []
      const middle = center.x + (t * dx * nx * (rx - ry) * (rx + ry)) / radius
      const half = rx * (ry / radius) * Math.sqrt(1 - t * t)
      return [[middle - half, middle + half]]
    }
  } else {
    let vertices: readonly Point[]
    if ("points" in region) {
      if (region.closed !== true || region.points.length < 3) throw new RangeError("Expected a closed polygon.")
      vertices = region.points
    } else {
      const { topLeft, topRight, bottomRight, bottomLeft } = anchors(region)
      vertices = [topLeft, topRight, bottomRight, bottomLeft]
    }
    const points = vertices.map(project)
    for (const point of points) {
      low = Math.min(low, point.y)
      high = Math.max(high, point.y)
    }
    intervals = (offset) => sections(points, offset)
  }
  const first = Math.ceil(low / step),
    last = Math.floor(high / step)
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last - first + 1 > limit)
    throw new RangeError("Sweep work limit exceeded.")
  const rows: { index: number; spans: Line[] }[] = []
  let count = 0
  for (let index = first; index <= last; index++) {
    const offset = index * step
    const p = place(initial, nx * offset, ny * offset)
    const spans: Line[] = []
    for (const [start, end] of intervals(offset)) {
      if (end - start <= Number.EPSILON * 8 * Math.max(high - low, Math.abs(start), Math.abs(end))) continue
      if (++count > limit) throw new RangeError("Sweep span limit exceeded.")
      spans.push({ from: place(p, start * dx, start * dy), to: place(p, end * dx, end * dy) })
    }
    if (spans.length) rows.push({ index: index || 0, spans })
  }
  return rows
}

export function hatch(region: Region, angle: number, step: number, origin?: Point, limit = 1000): readonly Line[] {
  return sweep(region, angle, step, origin, limit).flatMap((row) => row.spans)
}
