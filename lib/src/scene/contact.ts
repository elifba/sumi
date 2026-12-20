import type { Affine, Circle, Line, Point, Rect } from "../geometry/index.js"
import { bounds, union, type Box } from "./bounds.js"
import { finiteGap, radialRange, type Piece } from "./nearest.js"

type Outline = { edges: readonly Line[]; closed: boolean; evenodd?: boolean; compound?: boolean }
type Disk = Circle & { inner?: number }
export type Shape = Outline | Disk
export type Projection = {
  bounds: (map: Affine) => Rect
  pieces: (map: Affine) => Piece[]
  inside?: (point: Point) => boolean
}

function relative(curve: Projection, { from, to }: Line) {
  const size = length(from, to)
  const x = (to.x - from.x) / size,
    y = (to.y - from.y) / size
  const axes: Affine = [x, -y, y, x, -x * from.x - y * from.y, y * from.x - x * from.y]
  const box = curve.bounds(axes)
  // Reprojection can put a tangent a few floating-point units across its supporting line.
  const horizontal = Math.abs(from.x) + Math.abs(to.x),
    vertical = Math.abs(from.y) + Math.abs(to.y)
  const along = 8 * Number.EPSILON * (Math.abs(x) * horizontal + Math.abs(y) * vertical + size)
  const error = 8 * Number.EPSILON * (Math.abs(y) * horizontal + Math.abs(x) * vertical + box.height)
  return {
    axes,
    size,
    along,
    error,
    box,
    covered: box.x >= -along && box.x + box.width <= size + along,
    min: Math.abs(box.y) <= error ? 0 : box.y,
    max: Math.abs(box.y + box.height) <= error ? 0 : box.y + box.height,
  }
}

export function curveGap(curve: Projection, shape: Shape): number | undefined {
  if ("center" in shape) {
    const { center, radius, inner = 0 } = shape
    const { near, far } = radialRange(curve.pieces([1, 0, 0, 1, -center.x, -center.y]))
    const gap = Math.max((curve.inside?.(center) ? 0 : near) - radius, inner - far)
    if (!Number.isFinite(gap)) return
    const error = 16 * Number.EPSILON * (Math.abs(center.x) + Math.abs(center.y) + far + radius)
    return Math.abs(gap) <= error ? 0 : gap
  }
  if (shape.closed) return
  let min = Infinity
  for (const edge of shape.edges) {
    const gap = lineGap(curve, edge)
    if (gap === undefined) return
    min = Math.min(min, gap)
    if (min < 0) break
  }
  return Number.isFinite(min) ? min : undefined
}

function lineGap(curve: Projection, line: Line): number | undefined {
  const { covered, min, max, axes, size, along, error, box } = relative(curve, line)
  if (!min && !max) {
    const separation = Math.max(box.x - size, -box.x - box.width)
    return separation > along || (separation < -along && box.width > along) ? separation : 0
  }
  if (covered) return Math.max(min, -max)
  return finiteGap(curve.pieces(axes), size, along, error, !!curve.inside && min < 0 && max > 0)
}

export function containsCurve(shape: Shape, curve: Projection): boolean | undefined {
  if (!("edges" in shape) || !shape.closed || shape.compound || shape.edges.length ** 2 > 200000) return
  // A convex polygon is the intersection of its inward half-planes.
  let inside = true
  const center = { x: 0, y: 0 }
  for (const edge of shape.edges) {
    center.x += edge.from.x / shape.edges.length
    center.y += edge.from.y / shape.edges.length
    let direction = 0
    for (const { from } of shape.edges) {
      const sign = Math.sign(side(edge, from))
      if (!sign) continue
      if (direction && direction !== sign) return
      direction = sign
    }
    if (!direction) return
    const { min, max } = relative(curve, edge)
    if (direction > 0 ? min < 0 : max > 0) inside = false
  }
  return position(shape, center) > 0 ? inside : undefined
}

export function polygon(points: readonly Point[]): Outline {
  return { closed: true, edges: points.map((from, i) => ({ from, to: points[(i + 1) % points.length] ?? from })) }
}

function strip({ from, to }: Line, width: number, square: boolean): Outline {
  const scale = width / (2 * Math.hypot(to.x - from.x, to.y - from.y))
  const dx = (to.x - from.x) * scale,
    dy = (to.y - from.y) * scale
  const corner = (p: Point, sign: number, end: number) => ({
    x: p.x - sign * dy + (square ? end * dx : 0),
    y: p.y + sign * dx + (square ? end * dy : 0),
  })
  return polygon([corner(from, 1, -1), corner(to, 1, 1), corner(to, -1, 1), corner(from, -1, -1)])
}

export function ink(shape: Shape, filled: boolean, width: number, rect: boolean): Shape[] {
  if ("center" in shape) {
    return [
      {
        center: shape.center,
        radius: shape.radius + width / 2,
        inner: filled ? 0 : Math.max(0, shape.radius - width / 2),
      },
    ]
  }
  const result: Shape[] = []
  if (filled) {
    const first = shape.edges[0],
      last = shape.edges.at(-1)
    if (shape.closed) result.push(shape)
    else if (first && last && first !== last) {
      const closing = { from: last.to, to: first.from }
      result.push({
        ...shape,
        closed: true,
        edges: length(closing.from, closing.to) ? [...shape.edges, closing] : shape.edges,
      })
    }
  }
  if (width > 0) for (const edge of shape.edges) result.push(strip(edge, width, rect))
  return result
}

function length(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function at({ from, to }: Line, t: number): Point {
  if (t === 0) return from
  if (t === 1) return to
  return { x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y) }
}

function project({ from, to }: Line, p: Point): number {
  const x = to.x - from.x,
    y = to.y - from.y
  return ((p.x - from.x) * x + (p.y - from.y) * y) / (x * x + y * y)
}

function nearest(line: Line, p: Point): number {
  const t = project(line, p)
  return length(p, t <= 0 ? line.from : t >= 1 ? line.to : at(line, t))
}

function side({ from, to }: Line, p: Point): number {
  const a = (to.x - from.x) * (p.y - from.y),
    b = (to.y - from.y) * (p.x - from.x)
  return Math.abs(a - b) <= 8 * Number.EPSILON * (Math.abs(a) + Math.abs(b)) ? 0 : a - b
}

export function hasArea(edges: readonly (Line & { start?: true; curve?: unknown })[]): boolean {
  let base: Line | undefined
  for (const edge of edges) {
    if (edge.curve) return true
    if (edge.start) base = undefined
    if (base && side(base, edge.to) !== 0) return true
    if (!base && length(edge.from, edge.to) > 0) base = edge
  }
  return false
}

// A boundary point belongs to the shape, but does not prove overlap.
function position(shape: Outline, p: Point): number {
  let winding = 0
  for (const edge of shape.edges) {
    const { from, to } = edge
    const cross = side(edge, p)
    if (!cross && (p.x - from.x) * (p.x - to.x) <= 0 && (p.y - from.y) * (p.y - to.y) <= 0) return 0
    if (from.y <= p.y && p.y < to.y && cross > 0) winding++
    if (to.y <= p.y && p.y < from.y && cross < 0) winding--
  }
  return shape.closed && (shape.evenodd ? winding % 2 : winding) ? 1 : -1
}

function crosses(a: Line, b: Line): boolean {
  return side(a, b.from) * side(a, b.to) < 0 && side(b, a.from) * side(b, a.to) < 0
}

// Sample both sides of a boundary without crossing another edge.
function sides(edge: Line, p: Point, a: Outline, b?: Outline): Point[] {
  const size = length(edge.from, edge.to)
  let step = size / 2
  for (const shape of b ? [a, b] : [a])
    for (const other of shape.edges) {
      if (other === edge) continue
      if (!side(other, p)) {
        const t = project(other, p)
        if (t >= 0 && t <= 1) continue
      }
      step = Math.min(step, nearest(other, p) / 2)
    }
  const dx = (edge.from.y - edge.to.y) * (step / size),
    dy = (edge.to.x - edge.from.x) * (step / size)
  return [
    { x: p.x + dx, y: p.y + dy },
    { x: p.x - dx, y: p.y - dy },
  ]
}

export function contours(shapes: readonly Shape[], mode: "union" | "intersection" = "union"): Outline | undefined {
  const outlines = shapes.filter((shape) => "edges" in shape)
  if (outlines.length !== shapes.length) return
  const edges = outlines.flatMap((shape) => shape.edges)
  if (mode === "union" && outlines.every((shape) => !shape.closed)) return { edges, closed: false }
  if (outlines.some((shape) => !shape.closed) || edges.length * edges.length > 200000) return
  const all = { edges, closed: true }
  const boundary: Line[] = []
  const combine = mode === "union" ? Math.max : Math.min
  let budget = 200000
  for (const edge of edges) {
    for (const [start, end] of intervals(edge, all)) {
      budget -= edges.length
      if (budget < 0) return
      const p = at(edge, (start + end) / 2)
      // Keep one copy of each exposed span, including coincident outer edges.
      if (boundary.some((line) => !side(line, p) && project(line, p) > 0 && project(line, p) < 1)) continue
      const samples = sides(edge, p, all).map((q) => combine(...outlines.map((shape) => position(shape, q))))
      if (samples.includes(0)) return
      if (samples[0] !== samples[1]) boundary.push({ from: at(edge, start), to: at(edge, end) })
    }
  }
  if (!boundary.length && mode === "union") return
  return { edges: boundary, closed: true, evenodd: true, compound: true }
}

function clipDisk({ center, radius, inner = 0 }: Disk, crop: Rect, filled: boolean, strokeWidth: number) {
  const x = crop.x - center.x,
    y = crop.y - center.y
  const right = x + crop.width,
    bottom = y + crop.height
  const nearX = Math.max(0, x, -right),
    nearY = Math.max(0, y, -bottom)
  const farX = Math.max(-x, right),
    farY = Math.max(-y, bottom)
  const near = Math.hypot(nearX, nearY),
    far = Math.hypot(farX, farY)
  if (near >= radius || far <= inner) return { visible: [], box: null, fill: false, stroke: false }

  // At each extreme the other coordinate must reach the outer disk and escape the hole.
  function extent(start: number, end: number, closest: number, farthest: number) {
    const limit = Math.sqrt(Math.max(0, radius ** 2 - closest ** 2))
    const hole = Math.sqrt(Math.max(0, inner ** 2 - farthest ** 2))
    const low = Math.max(start, -limit),
      high = Math.min(end, limit)
    return [Math.abs(low) < hole ? hole : low, Math.abs(high) < hole ? -hole : high] as const
  }
  const [left, last] = extent(x, right, nearY, farY)
  const [top, base] = extent(y, bottom, nearX, farX)
  return {
    visible: undefined,
    box: bounds(left + center.x, top + center.y, last + center.x, base + center.y),
    fill: filled && near < radius - strokeWidth / 2,
    stroke: strokeWidth > 0 && far > radius - strokeWidth,
  }
}

export function clipInk(shapes: readonly Shape[] | undefined, clip: Rect, filled: boolean, strokeWidth: number) {
  const { x, y, width, height } = clip
  const visible: Shape[] = []
  let box: Box | null = null
  let fill = false,
    stroke = false
  if (width > 0 && height > 0) {
    if (!shapes) return
    const disk = shapes[0]
    if (disk && "center" in disk) return clipDisk(disk, clip, filled, strokeWidth)
    const crop = polygon([
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ])
    for (const [i, shape] of shapes.entries()) {
      const part = contours([shape, crop], "intersection")
      if (!part) return
      if (!part.edges.length) continue
      visible.push(part)
      if (filled && i === 0) fill = true
      else stroke = true
      for (const { from, to } of part.edges) box = union(box, bounds(from.x, from.y, to.x, to.y))
    }
  }
  return { visible, box, fill, stroke }
}

function diskGap(disk: Disk, other: Shape): number {
  if ("center" in other) {
    const d = length(disk.center, other.center)
    return Math.max(
      d - disk.radius - other.radius,
      (disk.inner ?? 0) - d - other.radius,
      (other.inner ?? 0) - d - disk.radius,
    )
  }
  const { center, radius, inner = 0 } = disk
  // If no boundary crosses the annulus, one interior point decides containment.
  const sample = inner ? { x: center.x + (inner + radius) / 2, y: center.y } : center
  if (other.closed && position(other, sample) > 0) return inner - radius
  let min = Infinity
  for (const edge of other.edges) {
    const far = Math.max(length(center, edge.from), length(center, edge.to))
    min = Math.min(min, Math.max(nearest(edge, center) - radius, inner - far))
  }
  return min
}

export function distance(a: Shape, b: Shape): number {
  if ("center" in a) return Math.max(0, diskGap(a, b))
  if ("center" in b) return Math.max(0, diskGap(b, a))
  if (a.closed && b.edges.some((edge) => position(a, edge.from) >= 0)) return 0
  let min = Infinity
  for (const edge of a.edges) {
    if (position(b, edge.from) >= 0) return 0
    for (const other of b.edges) {
      if (crosses(edge, other)) return 0
      min = Math.min(
        min,
        nearest(edge, other.from),
        nearest(edge, other.to),
        nearest(other, edge.from),
        nearest(other, edge.to),
      )
    }
  }
  return min
}

// Split at each boundary crossing. Testing vertices alone misses excursions through a concavity.
function* intervals(line: Line, shape: Outline): Generator<[number, number]> {
  const cuts = [0, 1]
  for (const edge of shape.edges) {
    const a = side(line, edge.from),
      b = side(line, edge.to)
    if (a * b < 0) cuts.push(project(line, at(edge, a / (a - b))))
    if (!a) cuts.push(project(line, edge.from))
    if (!b) cuts.push(project(line, edge.to))
  }
  let start = 0
  for (const end of cuts.toSorted((a, b) => a - b)) {
    if (end <= start || end > 1) continue
    yield [start, end]
    start = end
  }
}

function* spans(line: Line, shape: Outline): Generator<Point> {
  for (const [start, end] of intervals(line, shape)) yield at(line, (start + end) / 2)
}

export function contains(a: Shape, b: Shape): boolean {
  if ("center" in a) {
    if ("center" in b) return length(a.center, b.center) + b.radius <= a.radius
    return b.edges.every(({ from, to }) => length(a.center, from) <= a.radius && length(a.center, to) <= a.radius)
  }
  if ("center" in b) return position(a, b.center) > 0 && a.edges.every((edge) => nearest(edge, b.center) >= b.radius)
  if (!a.closed && b.closed) return false
  for (const edge of b.edges) {
    if (position(a, edge.from) < 0 || position(a, edge.to) < 0) return false
    for (const p of spans(edge, a)) if (position(a, p) < 0) return false
  }
  // The target can cover an entire hole without its own outline ever entering the hole.
  if (a.compound && b.closed) {
    for (const edge of a.edges)
      for (const p of spans(edge, b)) {
        if (sides(edge, p, a, b).some((q) => position(a, q) < 0 && position(b, q) > 0)) return false
      }
  }
  return true
}

function enters(a: Outline, b: Outline): boolean {
  for (const edge of a.edges) {
    for (const p of spans(edge, b)) {
      const where = position(b, p)
      if (where > 0) return true
      if (where === 0 && a.closed) {
        if (sides(edge, p, a, b).some((q) => position(a, q) > 0 && position(b, q) > 0)) return true
      }
    }
  }
  return false
}

export function overlaps(a: Shape, b: Shape): boolean {
  if ("center" in a) return diskGap(a, b) < 0
  if ("center" in b) return diskGap(b, a) < 0
  if (a.closed || b.closed) return (b.closed && enters(a, b)) || (a.closed && enters(b, a))
  return a.edges.some((edge) =>
    b.edges.some((other) => {
      if (crosses(edge, other)) return true
      if (side(edge, other.from) || side(edge, other.to)) return false
      const u = project(edge, other.from),
        v = project(edge, other.to)
      return Math.min(u, v) < 1 && Math.max(u, v) > 0
    }),
  )
}
