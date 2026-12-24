import { hypot } from "../math/finite.js"
import { steps } from "../math/index.js"
import { apply, translate } from "./affine.js"
import { direction, edgeLength, pointAt, projections, extremes, position, mapCurve, type PathEdge } from "./edge.js"
import { angle, distance, place, type Point, type Line } from "./linear.js"
import type { Path } from "./path.js"

export type PathPosition = Readonly<
  { t: number; edge?: number } | { distance: number } | { fraction: number } | { corresponding: PathLocation }
>
export type PathLocation = Readonly<{
  point: Point
  edge: number
  t: number
  tangent: (length: number) => Line
  normal: (length: number) => Line
}>
const owners = new WeakMap<PathLocation, Path>()
export const definitions = new WeakMap<Path, object>()

export function contact(a: PathLocation, b: PathLocation): Readonly<{ distance: number; angle: number; turn: number }> {
  const turn = angle(axis(a), axis(b))
  return { distance: distance(a.point, b.point), angle: Math.min(Math.abs(turn), 180 - Math.abs(turn)), turn }
}

function axis(pin: PathLocation): Point {
  const path = owners.get(pin)
  if (!path) throw new RangeError("Invalid path location.")
  return direction(path.edge(pin.edge), pin.t)
}

function location(path: Path, index: number, t: number): PathLocation {
  if (!Number.isFinite(t) || t < 0 || t > 1) throw new RangeError("Expected a parameter from 0 to 1.")
  const edge = path.edge(index),
    point = pointAt(edge, t)
  function guide(length: number, normal: boolean): Line {
    if (!(length > 0 && Number.isFinite(length))) throw new RangeError("Expected a positive length.")
    const { x, y } = direction(edge, t)
    const size = hypot(x, y)
    if (!size) throw new RangeError("Undefined tangent.")
    return Object.freeze({
      from: point,
      to: place(point, ((normal ? -y : x) / size) * length, ((normal ? x : y) / size) * length),
    })
  }
  const pin: PathLocation = Object.freeze({
    point,
    edge: index,
    t,
    tangent: (length: number) => guide(length, false),
    normal: (length: number) => guide(length, true),
  })
  owners.set(pin, path)
  return pin
}

type Sample = { t: number; distance: number }

export function lengths(path: Path, tolerance: number) {
  if (!(tolerance > 0 && Number.isFinite(tolerance))) throw new RangeError("Expected a positive length tolerance.")
  const ends: { distance: number; uncertainty: number }[] = []
  let total = 0,
    uncertainty = 0,
    loss = 0
  for (let i = 0; i < path.edgeCount; i++) {
    const edge = path.edge(i)
    const length = edgeLength(edge, tolerance / path.edgeCount)
    if (length === null) return null
    if (edge.curve && !(edge.curve.kind === "arc" && edge.curve.rx === edge.curve.ry))
      uncertainty += tolerance / path.edgeCount
    const adjusted = length - loss,
      next = total + adjusted
    if (!Number.isFinite(next)) return null
    loss = next - total - adjusted
    total = next
    ends.push({ distance: total, uncertainty })
  }
  return { total, ends, uncertainty }
}

function relative(edge: PathEdge, origin: Point): PathEdge {
  const map = translate(-origin.x, -origin.y)
  return { from: apply(map, edge.from), to: apply(map, edge.to), curve: mapCurve(edge.curve, map) }
}

// Keep only the current edge's subdivisions, independent of the number of edges in an imported path.
function parameters(source: PathEdge, length: number, error: number, budget: number) {
  const edge = relative(source, source.from)
  const samples: Sample[] = [{ t: 0, distance: 0 }]
  let t = 0,
    s = 0,
    cursor = 1
  const measured = edgeLength(edge, budget, (width, span) => {
    t += width
    s += span
    samples.push({ t, distance: s })
  })
  if (measured === null) throw new RangeError("Cannot measure the selected edge within tolerance.")
  return (goal: number) => {
    if (samples.length === 1) return goal / length
    while (cursor < samples.length - 1 && (samples[cursor]?.distance ?? 0) < goal) cursor++
    const a = samples[cursor - 1],
      b = samples[cursor]
    if (!a || !b) throw new RangeError("Distance outside the edge.")
    if (b.distance - goal <= error / 4) return b.t
    return parameter(edge, goal, a, b, error)
  }
}

function parameter(edge: PathEdge, goal: number, a: Sample, b: Sample, error: number): number {
  let lo = a.t,
    hi = b.t
  const start = pointAt(edge, lo),
    wanted = goal - a.distance
  let t = lo + ((hi - lo) * wanted) / (b.distance - a.distance)
  // The excess of arc length over any subchord is bounded by the gap for this leaf.
  for (let i = 0; i < 56; i++) {
    const s = distance(start, pointAt(edge, t))
    if (Math.abs(s - wanted) <= error / 4) return t
    if (s < wanted) lo = t
    else hi = t
    t = (lo + hi) / 2
    if (t === lo || t === hi) break
  }
  throw new RangeError("Cannot locate the requested distance within tolerance.")
}

function walk(path: Path, tolerance: number) {
  const table = lengths(path, tolerance / 4)
  if (!table?.total) throw new RangeError("Expected a measurable path of positive length.")
  const { ends, total, uncertainty } = table
  let i = 0,
    start = { distance: 0, uncertainty: 0 }
  let parameterAt: ReturnType<typeof parameters> | undefined
  function at(goal: number) {
    if (!Number.isFinite(goal) || goal < 0 || goal > total + uncertainty)
      throw new RangeError("Distance outside the path.")
    // At a measured join use the outgoing edge, even if subdivision put the join just beyond the target.
    while (i < ends.length) {
      const end = ends[i]
      if (!end) break
      const before = goal - start.distance,
        after = end.distance - goal
      if (before < after && before <= start.uncertainty) goal = start.distance
      else if (after >= 0 && after <= end.uncertainty) goal = end.distance
      if (end.distance > goal || end.distance === total) {
        const length = end.distance - start.distance
        const offset = Math.min(goal, total) - start.distance
        if (offset === 0 || offset === length) return location(path, i, offset / length)
        parameterAt ??= parameters(path.edge(i), length, tolerance, tolerance / 4 / path.edgeCount)
        return location(path, i, parameterAt(offset))
      }
      start = end
      parameterAt = undefined
      i++
    }
    throw new RangeError("Distance outside the path.")
  }
  return { total, uncertainty, at }
}

export function along(path: Path, step: number, limit: number): readonly PathLocation[] {
  if (!(step > 0 && Number.isFinite(step))) throw new RangeError("Expected a positive step.")
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError("Expected a positive limit.")
  const tolerance = Math.min(0.001, step / 4)
  const { total, uncertainty, at } = walk(path, tolerance)
  const aligned = Math.round(total / step) * step
  const end = aligned > 0 && Math.abs(total - aligned) <= uncertainty + Number.EPSILON * total ? aligned : total
  const targets = steps(0, end, step, { limit: path.closed && limit < Number.MAX_SAFE_INTEGER ? limit + 1 : limit })
  if (targets.length > limit && targets.at(-1) !== end) throw new RangeError("Too many path locations.")
  const result: PathLocation[] = []
  for (const s of targets) {
    if (path.closed && s === end) continue
    result.push(at(s === end ? total : s))
  }
  return Object.freeze(result)
}

export function locate(path: Path, where: PathPosition | PathLocation): PathLocation {
  if (!where || typeof where !== "object") throw new TypeError("Expected a path position.")
  if ("point" in where) {
    if (owners.get(where) !== path) throw new RangeError("Location belongs to another path.")
    return where
  }
  const keys = Object.keys(where)
  if ("t" in where && keys.every((k) => k === "edge" || k === "t")) {
    if (where.edge === undefined && path.edgeCount !== 1) throw new RangeError("Specify the edge.")
    return location(path, where.edge ?? 0, where.t)
  }
  if (keys.length === 1) {
    if ("corresponding" in where) {
      const pin = where.corresponding,
        owner = owners.get(pin)
      if (!owner || !definitions.has(owner) || definitions.get(owner) !== definitions.get(path))
        throw new RangeError("Expected the same path definition in this Scene.")
      return location(path, pin.edge, pin.t)
    }
    if ("distance" in where) return walk(path, 0.001).at(where.distance)
    if ("fraction" in where) {
      const row = walk(path, 0.001)
      if (!Number.isFinite(where.fraction) || where.fraction < 0 || where.fraction > 1)
        throw new RangeError("Invalid fraction.")
      return row.at(row.total * where.fraction)
    }
  }
  throw new TypeError("Select exactly one path position.")
}

export function nearest(path: Path, target: Point): readonly PathLocation[] | null {
  const p = position(target)
  const origin = { x: 0, y: 0 }
  let min = Infinity,
    bestError = 0,
    continuous = false
  const hits: PathLocation[] = []
  for (let i = 0; i < path.edgeCount; i++) {
    // Measure both residuals and roundoff in the query frame. A translation must not change a tie.
    const edge = relative(path.edge(i), p)
    const { curve } = edge
    const ts = projections(edge)
    let scale = Math.max(distance(origin, edge.from), distance(origin, edge.to))
    if (curve?.kind === "cubic") scale = Math.max(scale, distance(origin, curve.first), distance(origin, curve.last))
    if (curve?.kind === "quadratic") scale = Math.max(scale, distance(origin, curve.control))
    for (const t of ts ?? [0]) {
      const d = distance(origin, pointAt(edge, t))
      const error = 32 * Number.EPSILON * Math.max(scale, d)
      if (d < min - Math.max(error, bestError)) {
        hits.length = 0
        continuous = false
        min = d
        bestError = error
      }
      if (d <= min + Math.max(error, bestError)) {
        if (!ts) continuous = true
        else hits.push(location(path, i, t))
      }
    }
  }
  return continuous ? null : Object.freeze(hits)
}

export function extreme(path: Path, side: "top" | "bottom" | "left" | "right"): PathLocation {
  const key = side === "top" || side === "bottom" ? "y" : "x"
  const sign = side === "top" || side === "left" ? 1 : -1
  let best = Infinity,
    chosen: PathLocation | undefined,
    ambiguous = false
  for (let i = 0; i < path.edgeCount; i++) {
    const edge = path.edge(i),
      ts = extremes(edge, key)
    for (const t of ts ?? [0]) {
      if (ts && t === 1 && (path.closed || i + 1 < path.edgeCount)) continue
      const candidate = pointAt(edge, t)
      const value = candidate[key] * sign
      const error = chosen
        ? Number.EPSILON *
          Math.max(
            32 * distance(candidate, chosen.point),
            2 * Math.abs(candidate.x),
            2 * Math.abs(candidate.y),
            2 * Math.abs(chosen.point.x),
            2 * Math.abs(chosen.point.y),
          )
        : 0
      if (value < best - error) {
        best = value
        chosen = location(path, i, t)
        ambiguous = !ts
      } else if (Math.abs(value - best) <= error) ambiguous = true
    }
  }
  if (!chosen || ambiguous) throw new RangeError("The extreme is not unique. Select a path location.")
  return chosen
}
