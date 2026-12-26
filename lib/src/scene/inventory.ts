import { hypot } from "../math/finite.js"
import type { Occurrence } from "../core/index.js"
import { arcAxes, arcRadians, asCubic, traceCurve } from "../geometry/curve.js"
import { arcIntervals, clipArc, clipCubic } from "../geometry/clip.js"
import {
  apply,
  curveLength,
  distance,
  lerp,
  type Affine,
  type Arc,
  type Cubic,
  type Circle,
  type Ellipse,
  type Line,
  type Point,
  type Rect,
} from "../geometry/index.js"
import type { Shape } from "./shape.js"
import type { ComputedPaint } from "./paint.js"
import type { SceneNode } from "./measure.js"

type Metric<T = number> = T | "incomplete"
export type Inventory = Readonly<{
  unit: "mm"
  plotter: { penDown: Metric; penUp: Metric; penLifts: Metric; passes: Metric }
  laser: {
    closedCount: Metric
    openCount: Metric
    cutLength: Metric
    duplicateSegments: Metric
    nearClosedCount: Metric
  }
  print: {
    minStroke: Metric<number | null>
    minMargin: Metric<number | null>
    swatches: Metric<string[]>
    inkBounds: Metric<SceneNode["inkBounds"]>
  }
}>

export type Mark = {
  stableKey: string
  path: Occurrence["path"]
  map: Affine
  scale: number | undefined
  shape: Shape | undefined
  ellipse: Ellipse | undefined
  paint: ComputedPaint
  filled: boolean
  width: number
  clip: boolean | Rect
  pattern: readonly number[]
  painted: boolean
  paintKnown: boolean
  inkClipped: boolean
  fillUncertain?: boolean
  strokeUncertain?: boolean
}
type Budget = { remaining: number }
type Trace = (tolerance: number, append: (to: Point) => boolean) => boolean
type Circular = Circle & { span: number }
type Edge = Line & {
  curve?: { length: number | null; key?: string; circle?: Circular; trace?: Trace }
  visible?: boolean
}
type Run = { edges: readonly Edge[]; closed: boolean; tolerance?: number }

function metric(known: boolean, value: number): Metric {
  return known && Number.isFinite(value) ? value : "incomplete"
}

function length(edge: Edge): number {
  return edge.curve ? (edge.curve.length ?? NaN) : distance(edge.from, edge.to)
}

function backward({ from, to }: Line): boolean {
  return from.x > to.x || (from.x === to.x && from.y > to.y)
}

function reversed({ from, to, curve }: Edge): Edge {
  if (!curve?.circle) return { from: to, to: from }
  const circle = curve.circle
  return { from: to, to: from, curve: { ...curve, circle: { ...circle, span: -circle.span } } }
}

function key(edge: Edge, curve?: Cubic | Arc, map?: Affine): string {
  const { from, to, curve: part } = edge
  const reverse = backward(edge)
  const ends = reverse ? [to, from] : [from, to]
  if (part?.circle) {
    const sweep = part.circle.span > 0
    return JSON.stringify([...ends, part.circle.center, sweep !== reverse])
  }
  if (!curve || !map) {
    const [a, b] = ends
    if (a && b) return `${a.x},${a.y}|${b.x},${b.y}`
    return ""
  }
  if (curve.kind === "arc")
    return JSON.stringify([
      ...ends,
      curve.rx,
      curve.ry,
      curve.angle,
      curve.large,
      curve.sweep !== reverse,
      ...map.slice(0, 4),
    ])
  const controls = [apply(map, curve.first), apply(map, curve.last)]
  if (reverse) controls.reverse()
  return JSON.stringify([...ends, ...controls])
}

function pieces(line: Line, id: string, box: Rect, sections: ReturnType<typeof clipCubic>): Edge[] {
  const reverse = backward(line)
  return sections.map(({ from, to, visible, length: size, trace }, i) => ({
    from,
    to,
    visible,
    curve: {
      length: size,
      trace,
      key: sections.length === 1 ? id : JSON.stringify([id, box, reverse ? sections.length - i - 1 : i]),
    },
  }))
}

function runs({ path, map, shape, ellipse, scale, clip }: Mark): Run[] | undefined {
  const [a, b, c, d] = map
  const direction = a * d - b * c < 0 ? -1 : 1
  if (path) {
    const result: Run[] = []
    const error = 0.001 / path.segments.length
    let edges: Edge[] = []
    let tolerance = 0
    for (const { from, to, curve: source, start, command } of path.segments) {
      if (start && edges.length) {
        result.push({ edges, closed: false, tolerance })
        edges = []
        tolerance = 0
      }
      tolerance += error
      const line = { from: apply(map, from), to: apply(map, to) }
      if (source) {
        const curve = source.kind === "quadratic" ? asCubic(from, to, source) : source
        const id = key(line, curve, map)
        if (curve.kind === "arc" && curve.rx === curve.ry && scale) {
          const { span, u, center } = arcAxes(from, to, curve, map)
          const radius = hypot(u.x, u.y)
          edges.push({
            ...line,
            curve: {
              key: id,
              length: Math.abs(span) * radius,
              circle: { center, radius, span: direction * span },
            },
          })
        } else if (typeof clip === "object") {
          const sections =
            curve.kind === "arc"
              ? clipArc(line, arcRadians(from, to, curve, map), clip, error)
              : clipCubic(
                  line,
                  { kind: "cubic", first: apply(map, curve.first), last: apply(map, curve.last) },
                  clip,
                  error,
                )
          edges.push(...pieces(line, id, clip, sections))
        } else
          edges.push({
            ...line,
            curve: {
              length: curveLength(from, to, curve, error, map),
              key: id,
              trace: (limit, append) => traceCurve({ from, to }, curve, map, limit, append),
            },
          })
      } else if (line.from.x !== line.to.x || line.from.y !== line.to.y) edges.push(line)
      if (command === "Z") {
        if (edges.length) result.push({ edges, closed: true, tolerance })
        edges = []
        tolerance = 0
      }
    }
    if (edges.length) result.push({ edges, closed: false, tolerance })
    return result
  }
  if (ellipse) {
    const { center, rx, ry } = ellipse
    const start = { x: center.x + rx, y: center.y }
    const end = { x: center.x - rx, y: center.y }
    const first = apply(map, start)
    const arc: Arc = { kind: "arc", rx, ry, angle: 0, large: false, sweep: true }
    const signature = JSON.stringify([
      apply(map, center),
      (a * rx) ** 2 + (c * ry) ** 2,
      (b * rx) ** 2 + (d * ry) ** 2,
      a * b * rx * rx + c * d * ry * ry,
    ])
    if (typeof clip === "object" && !(shape && "center" in shape)) {
      const line = { from: first, to: first }
      const sections = clipArc(
        line,
        {
          u: { x: a * rx, y: b * rx },
          v: { x: c * ry, y: d * ry },
          start: 0,
          span: 2 * Math.PI,
        },
        clip,
        0.001,
      )
      return [{ edges: pieces(line, signature, clip, sections), closed: true }]
    }
    const half = shape && "center" in shape ? Math.PI * shape.radius : curveLength(start, end, arc, 0.0005, map)
    const edge: Edge = {
      from: first,
      to: first,
      curve: {
        length: half === null ? null : 2 * half,
        key: signature,
        ...(shape && "center" in shape
          ? { circle: { ...shape, span: direction * 2 * Math.PI } }
          : {
              trace: (tolerance: number, append: (to: Point) => boolean) =>
                traceCurve({ from: start, to: end }, arc, map, tolerance / 2, append) &&
                traceCurve({ from: end, to: start }, arc, map, tolerance / 2, append),
            }),
      },
    }
    return [{ edges: [edge], closed: true }]
  }
  if (shape && "edges" in shape) return [shape]
}

function point(edge: Edge, t: number): Point {
  if (t === 0) return edge.from
  if (t === 1) return edge.to
  if (edge.curve?.circle) {
    const { center, span } = edge.curve.circle
    const x = edge.from.x - center.x,
      y = edge.from.y - center.y
    const angle = span * t
    const change = -2 * Math.sin(angle / 2) ** 2,
      sin = Math.sin(angle)
    return { x: edge.from.x + x * change - y * sin, y: edge.from.y + x * sin + y * change }
  }
  return lerp(edge.from, edge.to, t)
}

function portion(edge: Edge, start: number, end: number, travel?: number): Edge {
  if (start === 0 && end === 1) return edge
  const line = {
    from: point(edge, start),
    to: point(edge, end),
    ...(edge.visible !== undefined && { visible: edge.visible }),
  }
  const circle = edge.curve?.circle
  if (!circle) return line
  return {
    ...line,
    curve: { length: travel ?? length(edge) * (end - start), circle: { ...circle, span: circle.span * (end - start) } },
  }
}

function plotEdges(
  run: Run,
  pattern: readonly number[],
  scale: number,
  budget: Budget,
): { edges: readonly Edge[]; deficit: number } | undefined {
  if (!run.edges.some((edge) => edge.curve?.trace)) return { edges: run.edges, deficit: 0 }
  const period = pattern.reduce((sum, n) => sum + n, 0) * scale
  const total = run.edges.reduce((sum, edge) => sum + length(edge), 0)
  if (!Number.isFinite(total) || !(period > 0)) return
  // Every pen lift uses two endpoints. Divide the path allowance across all possible dash boundaries.
  const allowance = run.tolerance ?? 0.001
  const boundaries = (1 + Math.ceil((total + allowance) / period)) * pattern.length
  if (!Number.isFinite(boundaries) || boundaries > budget.remaining + 2 * pattern.length) return
  const tolerance = allowance / (4 * boundaries * run.edges.length)
  const edges: Edge[] = []
  for (const edge of run.edges) {
    if (!edge.curve?.trace) {
      edges.push(edge)
      continue
    }
    let from = edge.from
    if (
      !edge.curve.trace(tolerance, (to) => {
        if (--budget.remaining < 0) return false
        edges.push({ from, to, ...(edge.visible !== undefined && { visible: edge.visible }) })
        from = to
        return true
      })
    )
      return
  }
  return { edges, deficit: tolerance * run.edges.length }
}

// Restart the dash pattern at each move, and continue the current dash across corners.
export function dashed(
  run: Run,
  pattern: readonly number[],
  scale: number,
  budget: Budget,
): { runs: Run[]; uncertain: boolean } | undefined {
  if (!pattern.every((n) => Number.isFinite(n) && n >= 0)) return
  const result: Run[] = []
  let index = 0,
    remaining = 0
  let edges: Edge[] = []
  const path = plotEdges(run, pattern, scale, budget)
  if (!path) return
  let uncertain = false
  let visible = path.edges[0]?.visible ?? true
  for (const edge of path.edges) {
    const next = edge.visible ?? true
    // Chords underestimate length. A dash boundary can fall on either side of the crop.
    const painting = index % 2 === 1
    if (path.deficit > 0 && visible !== next && remaining <= path.deficit && painting === next) uncertain = true
    visible = next
    const size = length(edge)
    if (!Number.isFinite(size)) return
    let error = 0
    for (let start = 0; start < size;) {
      while (remaining === 0) {
        if (--budget.remaining < 0) return
        remaining = (pattern[index % pattern.length] ?? 0) * scale
        index++
      }
      // Compensate for lost low bits so a fractional pattern cannot add a pass at the endpoint.
      const step = remaining - error
      const end = Math.min(start + step, size)
      if (end <= start) return
      if (index % 2) edges.push(portion(edge, start / size, end / size, end - start))
      else if (edges.length) {
        result.push({ edges, closed: false })
        edges = []
      }
      if (end === size) remaining = Math.max(0, start + step - size)
      else {
        error = end - start - step
        remaining = 0
      }
      start = end
    }
  }
  if (visible && path.deficit > 0 && index % 2 === 0 && remaining <= path.deficit) uncertain = true
  if (edges.length) result.push({ edges, closed: false })
  return { runs: result, uncertain }
}

function intervals(edge: Edge, box: Rect): [number, number][] | undefined {
  const circle = edge.curve?.circle
  if (!circle) {
    if (edge.curve) return
    let start = 0,
      end = 1
    for (const [axis, size] of [
      ["x", "width"],
      ["y", "height"],
    ] as const) {
      const offset = box[axis] - edge.from[axis],
        delta = edge.to[axis] - edge.from[axis]
      if (!delta) {
        if (offset > 0 || offset + box[size] < 0) end = 0
      } else {
        const a = offset / delta,
          b = (offset + box[size]) / delta
        start = Math.max(start, Math.min(a, b))
        end = Math.min(end, Math.max(a, b))
      }
    }
    return end > start ? [[start, end]] : []
  }
  const { center, radius, span } = circle
  const start = Math.atan2(edge.from.y - center.y, edge.from.x - center.x)
  return arcIntervals(edge, { u: { x: radius, y: 0 }, v: { x: 0, y: radius }, start, span }, box)
    .filter((piece) => piece.visible)
    .map((piece) => [piece.start, piece.end])
}

function clipped(run: Run, box: Rect): Run[] | undefined {
  if (!box.width || !box.height) return []
  const result: Run[] = []
  let edges: Edge[] = []
  let whole = true
  function lift() {
    whole = false
    if (edges.length) {
      result.push({ edges, closed: false })
      edges = []
    }
  }
  for (const original of run.edges) {
    if (original.visible !== undefined) {
      if (original.visible) edges.push(original)
      else lift()
      continue
    }
    // Clip both traversals in the same direction so duplicate cuts retain identical endpoints.
    const reverse = backward(original) && !original.curve?.trace
    const edge = reverse ? reversed(original) : original
    const spans = intervals(edge, box)
    if (!spans) return
    if (!spans.length) lift()
    for (const [start, end] of reverse ? spans.toReversed() : spans) {
      if (reverse ? end < 1 : start > 0) lift()
      const piece = portion(edge, start, end)
      edges.push(reverse ? reversed(piece) : piece)
      if (reverse ? start > 0 : end < 1) lift()
    }
  }
  if (edges.length) result.push({ edges, closed: whole && run.closed })
  return result
}

export function inventory(marks: readonly Mark[], root: SceneNode, margin: number | null): Inventory {
  let down = 0,
    up = 0,
    passes = 0,
    closed = 0,
    open = 0,
    cut = 0,
    duplicates = 0,
    near = 0
  let previous: Point | undefined
  const seen = new Set<string>(),
    colors = new Set<string>()
  const budget = { remaining: 200000 }
  let min = Infinity,
    plot = true,
    knownPasses = true,
    laser = true,
    knownWidth = true,
    knownColors = true
  for (const mark of marks) {
    const { paint, scale, width, clip, pattern } = mark
    if (!mark.paintKnown) knownColors = false
    const color = (value: string) => (value.toLowerCase() === "currentcolor" ? (paint.color ?? "black") : value)
    if (mark.filled) colors.add(color(paint.fill ?? "black"))
    if (!width) continue
    if (mark.strokeUncertain) {
      knownWidth = false
      laser = plot = false
      continue
    }
    if (mark.painted) {
      colors.add(color(paint.stroke ?? "black"))
      if (scale === undefined || mark.inkClipped || !Number.isFinite(width)) knownWidth = false
      min = Math.min(min, width)
    }
    const paths = clip === true ? undefined : runs(mark)
    if (!paths || clip === true) {
      laser = plot = false
      continue
    }
    for (const run of paths) {
      const cuts = clip ? clipped(run, clip) : [run]
      if (!cuts) {
        laser = plot = false
        continue
      }
      for (const path of cuts) {
        const from = path.edges[0]?.from,
          to = path.edges.at(-1)?.to
        if (!from || !to) continue
        if (path.closed) closed++
        else {
          open++
          const rounding = Number.EPSILON * Math.max(Math.abs(from.x), Math.abs(from.y), Math.abs(to.x), Math.abs(to.y))
          if (distance(from, to) <= 0.01 + rounding) near++
        }
        for (const edge of path.edges) {
          cut += length(edge)
          const id = edge.curve?.key ?? key(edge)
          if (seen.has(id)) duplicates++
          seen.add(id)
        }
      }
      let plotted: Run[] | undefined = cuts
      if (pattern.length) {
        const strokes = scale ? dashed(run, pattern, scale, budget) : undefined
        if (strokes?.uncertain) knownPasses = false
        plotted = strokes?.runs
        if (clip && plotted) {
          const visible: Run[] = []
          for (const stroke of plotted) {
            const fragments = clipped(stroke, clip)
            if (!fragments) {
              plot = false
              break
            }
            for (const fragment of fragments) visible.push(fragment)
          }
          plotted = visible
        }
      }
      if (!plotted) {
        plot = false
        continue
      }
      for (const path of plotted) {
        const from = path.edges[0]?.from,
          to = path.edges.at(-1)?.to
        if (!from || !to) continue
        if (previous) up += distance(previous, from)
        previous = to
        passes++
        for (const edge of path.edges) down += length(edge)
      }
    }
  }
  const boundsKnown = root.boundsKind.ink !== "unknown"
  return {
    unit: "mm",
    plotter: {
      penDown: metric(plot, down),
      penUp: metric(plot && knownPasses, up),
      penLifts: metric(plot && knownPasses, Math.max(0, passes - 1)),
      passes: metric(plot && knownPasses, passes),
    },
    laser: {
      closedCount: metric(laser, closed),
      openCount: metric(laser, open),
      cutLength: metric(laser, cut),
      duplicateSegments: metric(laser, duplicates),
      nearClosedCount: metric(laser, near),
    },
    print: {
      minStroke: !knownWidth ? "incomplete" : min === Infinity ? null : min,
      minMargin: boundsKnown ? margin : "incomplete",
      swatches: knownColors ? [...colors] : "incomplete",
      inkBounds: boundsKnown ? root.inkBounds : "incomplete",
    },
  }
}
