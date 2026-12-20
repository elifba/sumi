import { rotate } from "./affine.js"

export type Point = Readonly<{ x: number; y: number }>
export type Vec = Readonly<{ x: number; y: number }>
export type Segment = Readonly<{ length: number; angle: number }>
export type Line = Readonly<{ from: Point; to: Point }>
export type Equation = Readonly<{ origin: Point; direction: Vec }>
export type Rect = Readonly<Point & { width: number; height: number }>
export type Polygon = Readonly<{ points: readonly Point[]; closed: true }>
export type Polyline = Readonly<{ points: readonly Point[]; closed: false }>
export type Parallelogram = Readonly<{ points: readonly [Point, Point, Point, Point]; closed: true }>

type OffsetPoint = Point & { readonly [K in "left" | "right" | "up" | "down"]: (d: number) => OffsetPoint }
function offset(origin: Point, dx: number, dy: number): OffsetPoint {
  const x = origin.x + dx,
    y = origin.y + dy
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError("Expected finite coordinates.")
  const point = { x, y }
  return Object.freeze(
    Object.defineProperties(point, {
      left: { value: (d: number) => offset(point, -d, 0) },
      right: { value: (d: number) => offset(point, d, 0) },
      up: { value: (d: number) => offset(point, 0, -d) },
      down: { value: (d: number) => offset(point, 0, d) },
    }),
  ) as OffsetPoint
}

export const place = Object.assign(offset, {
  X: (p: Point, dx: number) => offset(p, dx, 0),
  Y: (p: Point, dy: number) => offset(p, 0, dy),
})

export function inset(box: Rect, amount: number): Rect {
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

export function vector({ length, angle }: Segment): Vec {
  if (!Number.isFinite(length) || length < 0 || !Number.isFinite(angle)) throw new RangeError("Invalid segment.")
  const [x, y] = rotate(angle)
  return { x: x * length, y: y * length }
}

export function line(from: Point, span: Segment): Line {
  const { x, y } = vector(span)
  return { from, to: place(from, x, y) }
}

function direction({ x, y }: Vec) {
  const length = Math.hypot(x, y)
  if (!length || !Number.isFinite(length)) throw new RangeError("Undefined line direction.")
  return { x: x / length, y: y / length, length }
}

export function equation({ from, to }: Line): Equation {
  const { x, y } = direction({ x: to.x - from.x, y: to.y - from.y })
  return { origin: from, direction: { x, y } }
}

export function segment({ from, to }: Line): Segment {
  const { x, y, length } = direction({ x: to.x - from.x, y: to.y - from.y })
  return { length, angle: (Math.atan2(y, x) * 180) / Math.PI }
}

function cross(a: Vec, b: Vec) {
  return a.x * b.y - a.y * b.x
}

export function intersect(a: Equation, b: Equation): Point | null {
  const u = direction(a.direction),
    v = direction(b.direction)
  const delta = { x: b.origin.x - a.origin.x, y: b.origin.y - a.origin.y }
  if (!Number.isFinite(delta.x) || !Number.isFinite(delta.y)) throw new RangeError("Invalid carrier origin.")
  const det = cross(u, v)
  if (!det) return null
  const t = cross(delta, v) / det
  return place(a.origin, t * u.x, t * u.y)
}

export function parallelogram(origin: Point, base: Segment, side: Segment): Parallelogram {
  const ab = vector(base),
    da = vector(side)
  if (!cross(direction(ab), direction(da)) || ((base.angle % 180) - (side.angle % 180)) % 180 === 0)
    throw new RangeError("Expected two independent sides.")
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
