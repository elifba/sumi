import { arcRadians } from "../geometry/curve.js"
import { apply, distance, type Affine, type Arc, type Bezier, type Ellipse, type Point } from "../geometry/index.js"

// Coordinates are polynomials in ascending powers of t, divided by the same positive weight.
export type Piece = { x: number[]; y: number[]; weight: number[] }

function elliptic(center: Point, u: Point, v: Point, start: number, span: number): Piece[] {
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
      return [center[key] + a, 2 * k * b, k * k * (center[key] - a)]
    }
    return { x: axis("x"), y: axis("y"), weight: [1, 0, k * k] }
  })
}

export function ellipsePieces({ center, rx, ry }: Ellipse, map: Affine): Piece[] {
  const [a, b, c, d] = map
  return elliptic(apply(map, center), { x: a * rx, y: b * rx }, { x: c * ry, y: d * ry }, 0, 2 * Math.PI)
}

export function curvePieces(from: Point, to: Point, curve: Bezier | Arc, map: Affine): Piece[] {
  if (curve.kind === "arc") {
    const { center, u, v, start, span } = arcRadians(from, to, curve, map)
    return elliptic(center, u, v, start, span)
  }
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

function value(p: number[], t: number): number {
  return p.reduceRight((sum, c) => sum * t + c, 0)
}

function derivative(p: number[]): number[] {
  return p.slice(1).map((c, i) => c * (i + 1))
}

function product(a: number[], b: number[]): number[] {
  const result = Array<number>(a.length + b.length - 1).fill(0)
  for (const [i, x] of a.entries()) for (const [j, y] of b.entries()) result[i + j] = (result[i + j] ?? 0) + x * y
  return result
}

function root(p: number[], left: number, right: number): number {
  const increasing = value(p, left) < 0
  for (let i = 0; i < 56; i++) {
    const mid = (left + right) / 2
    if (mid === left || mid === right) break
    const y = value(p, mid)
    if (increasing ? y < 0 : y > 0) left = mid
    else right = mid
  }
  return (left + right) / 2
}

// Keep derivative roots too. They split [0,1] into monotone intervals and include repeated roots.
function samples(p: number[]): number[] {
  if (p.length < 2) return [0, 1]
  const result = [0]
  let a = 0
  for (const b of samples(derivative(p)).slice(1)) {
    const low = value(p, a),
      high = value(p, b)
    if ((low < 0 && high > 0) || (low > 0 && high < 0)) result.push(root(p, a, b))
    result.push(b)
    a = b
  }
  return result
}

function velocity(p: number[], weight: number[]) {
  const correction = product(p, derivative(weight))
  return product(derivative(p), weight).map((c, i) => c - (correction[i] ?? 0))
}

function normals(x: number[], dx: number[], vertical: number[]) {
  return samples(product(x, dx).map((c, i) => c + (vertical[i] ?? 0)))
}

function extrema(pieces: Piece[]) {
  return pieces.flatMap(({ x, y, weight }) =>
    [...samples(velocity(x, weight)), ...samples(velocity(y, weight))].map((t) => {
      const w = value(weight, t)
      return { x: value(x, t) / w, y: value(y, t) / w }
    }),
  )
}

// The box gap is exact only when two points on the curves attain it.
export function alignedGap(first: Piece[], second: Piece[]) {
  const a = extrema(first),
    b = extrema(second)
  function gap(axis: "x" | "y") {
    const left = a.map((p) => p[axis]),
      right = b.map((p) => p[axis])
    return Math.max(0, Math.min(...left) - Math.max(...right), Math.min(...right) - Math.max(...left))
  }
  const lower = Math.hypot(gap("x"), gap("y"))
  if (!lower || !Number.isFinite(lower)) return
  for (const p of a)
    for (const q of b) {
      if (distance(p, q) === lower) return lower
    }
}

export function radialRange(pieces: Piece[]) {
  let near = Infinity,
    far = 0
  for (const { x, y, weight } of pieces) {
    for (const t of normals(x, velocity(x, weight), product(y, velocity(y, weight)))) {
      const radius = Math.hypot(value(x, t), value(y, t)) / value(weight, t)
      near = Math.min(near, radius)
      far = Math.max(far, radius)
    }
  }
  return { near, far }
}

// A negative result indicates an interior intersection. Only disjoint pairs need a magnitude.
export function finiteGap(
  pieces: Piece[],
  size: number,
  along: number,
  error: number,
  crossesEllipse: boolean,
): number | undefined {
  let gap = Infinity,
    side = 0
  let contact: boolean | undefined
  let left = Infinity,
    right = -Infinity
  function touch(u: number): boolean {
    left = Math.min(left, u)
    right = Math.max(right, u)
    if (u >= -along && u <= size + along) gap = 0
    return u > along && u < size - along
  }
  for (const { x, y, weight } of pieces) {
    const dx = velocity(x, weight),
      dy = velocity(y, weight)
    const turns = samples(dy)
    const candidates = [...turns]
    let previous = 0
    // Follow consecutive sides through piece boundaries. A tangent stays on the same side.
    for (const t of turns) {
      const w = value(weight, t)
      const v = value(y, t) / w
      if (Math.abs(v) <= error) {
        contact = touch(value(x, t) / w)
      } else {
        if (side && side !== Math.sign(v)) {
          if (contact) return -1
          if (contact === undefined) {
            const cut = root(y, previous, t)
            if (touch(value(x, cut) / value(weight, cut))) return -1
          }
        }
        side = Math.sign(v)
        contact = undefined
      }
      previous = t
    }
    const vertical = product(y, dy)
    // Outside the segment projection, a nearest point has a normal through an endpoint.
    for (const end of [0, size]) {
      const offset = x.map((c, i) => c - end * (weight[i] ?? 0))
      candidates.push(...normals(offset, dx, vertical))
    }
    for (const t of candidates) {
      const w = value(weight, t)
      const u = value(x, t) / w,
        v = value(y, t) / w
      gap = Math.min(gap, Math.hypot(Math.max(0, -u, u - size), v))
    }
  }
  if (crossesEllipse && Math.max(0, left) + along < Math.min(size, right)) return -1
  return Number.isFinite(gap) ? gap : undefined
}
