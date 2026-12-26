import { convertUnit, type Canvas } from "../canvas/index.js"
import { identity, pitch, type Rect } from "../geometry/index.js"
import { contains, containsCurve, contours, curveGap, distance, overlaps, type Shape } from "./shape.js"
import type { Parts, SceneNode } from "./measure.js"
import { alignedGap } from "./gap.js"
import { matches } from "./selector.js"

type Selection = string | readonly string[]
type Pair<T> = { a: string; b: string } & T

export type Spatial = Readonly<{
  select: (selector: Selection) => SceneNode[]
  subtree: (selector: Selection) => SceneNode[]
  distance: (a: string, b: string, basis?: "centerline" | "ink") => Pair<{ distance: number | null | "needs-dom" }>[]
  contains: (a: string, b: string) => Pair<{ contains: boolean | "needs-dom" }>[]
  occluded: (a: string, b?: string) => Pair<{ occluded: boolean | "needs-dom" }>[]
  overlaps: (a: string, b?: string) => Pair<{ overlaps: boolean | "needs-dom" }>[]
  pitch: (selector: Selection, basis?: "centerline" | "ink") => number[]
  aligned: (selector: string, axis: "x" | "y", tolerance?: number) => boolean | [] | "needs-dom"
  spacing: (selector: Selection, axis: "x" | "y") => number[] | "needs-dom"
  clearance: (
    selector: Selection,
    box?: "inner" | "trim" | "bleed",
    basis?: "centerline" | "ink",
  ) => (number | null | "needs-dom")[]
}>

function centers(nodes: SceneNode[], axis: "x" | "y"): number[] | "needs-dom" {
  if (axis !== "x" && axis !== "y") throw new TypeError("Expected axis x or y.")
  if (nodes.length === 1) throw new RangeError("Select at least two occurrences.")
  const positions: number[] = []
  for (const node of nodes) {
    if (node.boundsKind.geometry === "unknown") return "needs-dom"
    const box = node.geometryBounds
    if (!box) throw new RangeError("An empty shape has no center.")
    positions.push(axis === "x" ? box.x + box.width / 2 : box.y + box.height / 2)
  }
  return positions.toSorted((a, b) => a - b)
}

export function clearance(canvas: Canvas, extent: Rect | null, frame: Rect): number | null {
  if (!extent) return null
  const mm = convertUnit(1, canvas.unit, "mm") / canvas.scale
  const left = (frame.x - canvas.trim.x) * mm,
    top = (frame.y - canvas.trim.y) * mm
  const right = left + frame.width * mm,
    bottom = top + frame.height * mm
  const { x, y, width, height } = extent
  return Math.min(x - left, y - top, right - (x + width), bottom - (y + height))
}

export function spatial(canvas: Canvas, nodes: readonly SceneNode[], parts: ReadonlyMap<SceneNode, Parts>): Spatial {
  function select(selector: Selection): SceneNode[] {
    if (typeof selector === "string") return nodes.filter(matches(selector))
    const keys = new Set(selector)
    return nodes.filter((node) => keys.has(node.stableKey))
  }
  function pairs<T>(a: string, b: string, measure: (left: SceneNode, right: SceneNode) => T): Pair<T>[] {
    const left = select(a),
      right = a === b ? left : select(b)
    const seen = new Set<SceneNode>(),
      candidates = new Set(right)
    const shared = left.filter((node) => candidates.has(node)).length
    if (left.length * right.length - (shared * (shared + 1)) / 2 > 200000)
      throw new RangeError("Spatial pair limit exceeded.")
    const result: Pair<T>[] = []
    for (const first of left) {
      for (const second of right) {
        if (first === second || (candidates.has(first) && seen.has(second))) continue
        result.push({ a: first.stableKey, b: second.stableKey, ...measure(first, second) })
      }
      seen.add(first)
    }
    return result
  }
  function separation(first: SceneNode, second: SceneNode, key: "geometry" | "ink" | "overlap") {
    const basis = key === "ink" ? "ink" : "geometry"
    let min = Infinity,
      unknown = false
    function compare(a: Parts, b: Parts): void {
      const left = a[basis],
        right = b[basis]
      if (min < 0 || left?.length === 0 || right?.length === 0) return
      if (a.members) {
        for (const child of a.members) compare(child, b)
      } else if (b.members) {
        for (const child of b.members) compare(a, child)
      } else if (left && right) {
        for (const x of left)
          for (const y of right) {
            if (key === "overlap") min = overlaps(x, y) ? -1 : Math.min(min, 0)
            else min = Math.min(min, distance(x, y))
          }
      } else if (a.projection && b.projection) {
        const gap = alignedGap(a.projection.pieces(identity), b.projection.pieces(identity))
        if (gap === undefined) unknown = true
        else if (key !== "ink") min = Math.min(min, gap)
        else if (a.outset !== undefined && b.outset !== undefined) min = Math.min(min, gap - a.outset - b.outset)
        else unknown = true
      } else {
        const curve = left ? b : a
        const shapes = left ?? right
        const outset = key === "ink" ? curve.outset : 0
        if (!curve.projection || !shapes || outset === undefined) {
          unknown = true
          return
        }
        for (const shape of shapes) {
          const gap = curveGap(curve.projection, shape)
          if (gap === undefined) unknown = true
          else min = Math.min(min, gap - outset)
        }
      }
    }
    const a = parts.get(first),
      b = parts.get(second)
    if (a && b) compare(a, b)
    if (Number.isFinite(min) && (!unknown || min < 0 || (min === 0 && key !== "overlap"))) return min
  }
  return {
    select,
    subtree(selector) {
      const result: SceneNode[] = []
      let end = 0
      for (const node of select(selector)) {
        const part = parts.get(node)
        if (!part || part.order <= end) continue
        for (let i = part.order - 1; i < part.last; i++) {
          const member = nodes[i]
          if (member) result.push(member)
        }
        end = part.last
      }
      return result
    },
    distance(a, b, basis = "centerline") {
      if (basis !== "centerline" && basis !== "ink") throw new TypeError("Expected centerline or ink.")
      const key = basis === "ink" ? "ink" : "geometry"
      return pairs(a, b, (first, second) => {
        const left = parts.get(first)?.[key],
          right = parts.get(second)?.[key]
        if (left?.length === 0 || right?.length === 0) return { distance: null }
        if (!left || !right) {
          const gap = separation(first, second, key)
          return { distance: gap === undefined ? ("needs-dom" as const) : Math.max(0, gap) }
        }
        let min = Infinity
        for (const x of left) for (const y of right) min = Math.min(min, distance(x, y))
        return { distance: Number.isFinite(min) ? min : ("needs-dom" as const) }
      })
    },
    contains(a, b) {
      const groups = new Map<SceneNode, Shape | undefined>()
      return pairs(a, b, (first, second) => {
        const left = parts.get(first)?.geometry,
          right = parts.get(second)?.geometry
        if (left?.length === 0 || right?.length === 0) return { contains: false }
        const outer = first.geometryBounds,
          inner = second.geometryBounds
        if (
          outer &&
          inner &&
          (inner.x < outer.x ||
            inner.y < outer.y ||
            inner.x + inner.width > outer.x + outer.width ||
            inner.y + inner.height > outer.y + outer.height)
        )
          return { contains: false }
        if (!left || !right) {
          const curve = parts.get(second)?.projection
          const covered = left?.length === 1 && left[0] && curve ? containsCurve(left[0], curve) : undefined
          return { contains: covered ?? ("needs-dom" as const) }
        }
        for (const y of right) {
          if (left.some((x) => contains(x, y))) continue
          if (left.length === 1) return { contains: false }
          if (!groups.has(first)) groups.set(first, contours(left))
          const group = groups.get(first)
          if (!group) return { contains: left.every((x) => distance(x, y) > 0) ? false : ("needs-dom" as const) }
          if (!contains(group, y)) return { contains: false }
        }
        return { contains: true }
      })
    },
    occluded(a, b = a) {
      return pairs(a, b, (first, second) => {
        const target = parts.get(first),
          cover = parts.get(second)
        const unknown = { occluded: "needs-dom" as const }
        if (!target || !cover) return unknown
        if (
          target.order >= cover.order ||
          cover.layer > target.order ||
          cover.opaque === false ||
          target.ink?.length === 0 ||
          cover.ink?.length === 0
        )
          return { occluded: false }
        const inner = first.inkBounds,
          outer = second.inkBounds
        if (
          inner &&
          outer &&
          (inner.x < outer.x ||
            inner.y < outer.y ||
            inner.x + inner.width > outer.x + outer.width ||
            inner.y + inner.height > outer.y + outer.height)
        )
          return { occluded: false }
        if (!target.ink || !cover.ink || cover.opaque === undefined || target.last >= cover.order) return unknown
        const regions = cover.ink
        for (const mark of target.ink) {
          if (
            regions.some(
              (region) =>
                contains(region, mark) &&
                !(
                  "center" in region &&
                  region.inner &&
                  overlaps({ center: region.center, radius: region.inner }, mark)
                ),
            )
          )
            continue
          if (regions.length > 1 && regions.some((region) => overlaps(region, mark))) return unknown
          return { occluded: false }
        }
        return { occluded: true }
      })
    },
    overlaps(a, b = a) {
      return pairs(a, b, (first, second) => {
        const left = parts.get(first)?.geometry,
          right = parts.get(second)?.geometry
        if (left?.length === 0 || right?.length === 0) return { overlaps: false }
        const one = first.geometryBounds,
          two = second.geometryBounds
        if (
          one &&
          two &&
          (one.x + one.width < two.x ||
            two.x + two.width < one.x ||
            one.y + one.height < two.y ||
            two.y + two.height < one.y)
        )
          return { overlaps: false }
        if (!left || !right) {
          const gap = separation(first, second, "overlap")
          return { overlaps: gap === undefined ? ("needs-dom" as const) : gap < 0 }
        }
        return { overlaps: left.some((x) => right.some((y) => overlaps(x, y))) }
      })
    },
    pitch(selector, basis = "centerline") {
      const selected = select(selector)
      const lines = selected.flatMap((node) => {
        const source = parts.get(node)?.lines ?? []
        const segments = basis === "ink" ? source.filter((line) => line.width !== 0) : source
        if (!segments.length) throw new RangeError("Select straight segments for pitch.")
        return segments
      })
      return pitch(lines, basis)
    },
    aligned(selector, axis, tolerance = 0.01) {
      if (!Number.isFinite(tolerance) || tolerance < 0) throw new RangeError("Expected a nonnegative tolerance.")
      const positions = centers(select(selector), axis)
      if (positions === "needs-dom") return positions
      const first = positions[0],
        last = positions.at(-1)
      if (first === undefined || last === undefined) return []
      return last <= first + tolerance
    },
    spacing(selector, axis) {
      const positions = centers(select(selector), axis)
      if (positions === "needs-dom") return positions
      const gaps: number[] = []
      let previous: number | undefined
      for (const position of positions) {
        if (previous !== undefined) gaps.push(position - previous)
        previous = position
      }
      return gaps
    },
    clearance(selector, box = "trim", basis = "centerline") {
      return select(selector).map((node) => {
        if (node.boundsKind[basis === "ink" ? "ink" : "geometry"] === "unknown") return "needs-dom"
        const extent = basis === "ink" ? node.inkBounds : node.geometryBounds
        return clearance(canvas, extent, canvas[box])
      })
    },
  }
}
