import { hypot } from "../math/finite.js"
import { distance } from "../geometry/index.js"
import { normals, velocity, type Piece } from "../geometry/projection.js"
import { product, root, samples, value } from "../math/polynomial.js"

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
  const lower = hypot(gap("x"), gap("y"))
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
      const radius = hypot(value(x, t), value(y, t)) / value(weight, t)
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
      gap = Math.min(gap, hypot(Math.max(0, -u, u - size), v))
    }
  }
  if (crossesEllipse && Math.max(0, left) + along < Math.min(size, right)) return -1
  return Number.isFinite(gap) ? gap : undefined
}
