import { hypot } from "../math/finite.js"
import { round, tan } from "../math/index.js"
import { canvasOf } from "./canvas.js"
import { clearance, spatial, type Spatial } from "./spatial.js"
import { paths } from "./path.js"
import { inspectPath, type PathQuery, type PathResult } from "./query.js"
import { documents, type ScopedDoc } from "./doc.js"
import type { Canvas } from "../canvas/index.js"
import { preRender, type NodeMeta, type Occurrence, type PreRender, type Document } from "../core/index.js"
import { coordinates, type SceneCanvas } from "../canvas/coordinates.js"
import { clipBox, local, descend, intersect, viewport, type Viewport } from "./transform.js"
import {
  apply,
  compose,
  translate,
  curveBounds,
  type Affine,
  type Arc,
  type Circle,
  type Ellipse,
  type Line,
  type Point,
  type Rect,
} from "../geometry/index.js"
import { dashed, inventory, type Mark, type Inventory } from "./inventory.js"
import { appearance, coverage, inheritance, type ComputedPaint } from "./paint.js"
import { occurrence, snapshot, type Placement } from "./snapshot.js"
import { descriptors, type HandleDescriptor } from "./handle.js"
import type { Fingerprints, SceneSnapshot } from "./schema.js"
import { clipInk, contours, hasArea, polygon, ink, type Shape, type Projection } from "./shape.js"
import { bounds, union } from "./bounds.js"
import { curvePieces, ellipsePieces } from "../geometry/projection.js"

const nonRendered = new Set([
  "title",
  "desc",
  "metadata",
  "style",
  "symbol",
  "mask",
  "clipPath",
  "defs",
  "pattern",
  "linearGradient",
  "radialGradient",
])
const trees = new WeakMap<Scene, PreRender>()
const tracers = new WeakMap<
  Scene,
  (stableKey: string) =>
    | {
        node: ReturnType<typeof occurrence>
        ancestors: {
          stableKey: string
          tag: string
          href?: string | undefined
          localToMm: readonly number[]
          source?: NodeMeta["source"]
        }[]
      }
    | undefined
>()
export function isSceneFor(scene: Scene, tree: PreRender): boolean {
  const own = trees.get(scene)
  return !!own && own.root.original === tree.root.original && own.precision === tree.precision
}
export function traceOccurrence(scene: Scene, stableKey: string) {
  return tracers.get(scene)?.(stableKey)
}

type Stroke = Line & { width?: number }
export type Parts = {
  order: number
  last: number
  opaque?: boolean
  layer: number
  lines: Stroke[]
  geometry: Shape[] | undefined
  ink: Shape[] | undefined
  projection?: Projection
  members?: Parts[]
  outset?: number
}

export type SceneNode = NodeMeta & {
  tag: string
  id?: string
  class?: string
  href?: string
  geometryBounds: Rect | null
  strokeBounds: Rect | null
  inkBounds: Rect | null
  boundsKind: Record<"geometry" | "stroke" | "ink", "analytic" | "unknown">
}
export type Scene = Spatial &
  Readonly<{
    unit: "mm"
    canvas: SceneCanvas
    handles: readonly HandleDescriptor[]
    nodes: readonly SceneNode[]
    /** Read an occurrence in trim-relative millimeters. Use space "local" for the original path coordinates. */
    path: ReturnType<typeof paths>
    inspectPath: (query: PathQuery) => PathResult
    doc: (stableKey?: string) => ScopedDoc[]
    /** Measure a definition by ID in source units, before placement. */
    localBounds: (selector: string, options?: { slant?: number }) => Readonly<Rect>
    /** Width and height of a definition in the same source units as localBounds. */
    localSize: (
      selector: string,
      options?: { slant?: number; precision?: number },
    ) => Readonly<{ width: number; height: number }>
    inventory: () => Inventory
    ink: () => readonly Readonly<{
      stableKey: string
      filled: boolean
      clipped: boolean
      strokeWidth?: number | null
    }>[]
    snapshot: (fingerprints?: Fingerprints) => SceneSnapshot
  }>

function ellipseBounds({ center, rx, ry }: Ellipse, map: Affine, p = apply(map, center)): Rect {
  const [a, b, c, d] = map
  const dx = c === 0 ? Math.abs(a * rx) : hypot(a * rx, c * ry),
    dy = b === 0 ? Math.abs(d * ry) : hypot(b * rx, d * ry)
  return { x: p.x - dx, y: p.y - dy, width: 2 * dx, height: 2 * dy }
}

function radial(value: unknown, view: Viewport): number {
  return typeof value === "number" ? value : local(value, hypot(view.width, view.height) / Math.SQRT2)
}

function effectiveClip(clip: Rect | boolean, box: Rect | null): Rect | boolean {
  if (typeof clip === "boolean" || !box) return clip
  const right = clip.x + clip.width,
    bottom = clip.y + clip.height
  if (box.x >= clip.x && box.y >= clip.y && box.x + box.width <= right && box.y + box.height <= bottom) return false
  if (box.x > right || box.y > bottom || box.x + box.width < clip.x || box.y + box.height < clip.y)
    return { x: 0, y: 0, width: 0, height: 0 }
  return clip
}

function strokeBounds({ from, to }: Line, width: number): Rect {
  const box = bounds(from.x, from.y, to.x, to.y)
  const scale = width / (2 * hypot(box.width, box.height))
  const dx = box.height * scale,
    dy = box.width * scale
  return { x: box.x - dx, y: box.y - dy, width: box.width + 2 * dx, height: box.height + 2 * dy }
}

function circleDashes(
  { center, radius }: Circle,
  map: Affine,
  width: number,
  pattern: readonly number[],
  scale: number,
  budget: { remaining: number },
): Rect | null | undefined {
  if (width > 2 * radius) return
  const [a, b, c, d] = map
  const turn = 2 * Math.PI
  const axis = { from: { x: 0, y: 0 }, to: { x: turn * radius, y: 0 } }
  const strokes = dashed({ edges: [axis], closed: true }, pattern, scale, budget)
  if (!strokes) return
  const start = Math.atan2(b, a)
  const direction = a * d - b * c < 0 ? -1 : 1
  let box: Rect | null = null
  function include(angle: number) {
    const dx = Math.cos(angle),
      dy = Math.sin(angle)
    const x = center.x + radius * dx,
      y = center.y + radius * dy
    const u = (width * dx) / 2,
      v = (width * dy) / 2
    box = union(box, bounds(x - u, y - v, x + u, y + v))
  }
  // The extremes of each butt-capped sector occur at its ends or a cardinal direction.
  for (const run of strokes.runs)
    for (const edge of run.edges) {
      const first = start + (direction * edge.from.x) / radius
      const last = start + (direction * edge.to.x) / radius
      include(first)
      include(last)
      const quarter = Math.PI / 2
      for (let i = Math.ceil(Math.min(first, last) / quarter); i <= Math.max(first, last) / quarter; i++)
        include(i * quarter)
    }
  return box
}

function hasVisibleFilter(value: string | undefined): boolean {
  if (!value || value === "none") return false
  const alpha = /^drop-shadow\(.*rgba\([^)]*,\s*([^,\s)]+)\)\)$/.exec(value)?.[1]
  if (alpha !== undefined) {
    const parsed = Number(alpha)
    if (Number.isFinite(parsed) && parsed <= 0) return false
  }
  return true
}

function measureSubtree(tree: PreRender, subject: Occurrence, space: Viewport, geometryOnly = false) {
  const nodes: SceneNode[] = []
  const placements: Placement[] = []
  const parts = new Map<SceneNode, Parts>()
  const marks: Mark[] = []
  let inherited: Map<Occurrence, ComputedPaint> | undefined
  const getInherited = () => (inherited ??= inheritance(tree.root))
  const dashBudget = { remaining: 200000 }
  const styles = new Map<Occurrence, { parent: ComputedPaint; paint: ComputedPaint }>()
  function resolvePaint(node: Occurrence, parent: ComputedPaint, instance: boolean) {
    const cached = instance && styles.get(node)
    if (cached && cached.parent === parent) return cached.paint
    let paint = appearance(node, parent)
    if (paint === parent && (node.strokeWidth !== undefined || node.dash)) paint = { ...parent }
    if (node.strokeWidth !== undefined) paint["stroke-width"] = String(node.strokeWidth)
    if (node.dash) paint["stroke-dasharray"] = node.dash.join(" ")
    if (instance) styles.set(node, { parent, paint })
    return paint
  }
  function visit(
    node: Occurrence,
    prefix: string,
    parentKey: string | null,
    parentView: Viewport,
    parent: ComputedPaint,
    hidden = false,
    clipped: boolean | Rect = false,
    use?: Occurrence,
    layer = 0,
    filtered = false,
  ): SceneNode {
    const { tag, attrs, original } = node
    const frame = node !== tree.root && (tag === "svg" || tag === "symbol")
    const view = descend(node, parentView, frame, use)
    const { map } = view
    const [a, b, c, d] = map
    const scale = b === 0 ? Math.abs(a) : hypot(a, b)
    const uniform = scale === (c === 0 ? Math.abs(d) : hypot(c, d)) && a * c + b * d === 0
    const paint = geometryOnly ? parent : resolvePaint(node, parent, !!prefix)
    if (Number(paint.opacity ?? 1) < 1) layer = nodes.length + 1
    hidden ||= paint.display === "none" || Number(paint.opacity) <= 0
    filtered ||= hasVisibleFilter(node.css.filter ?? attrs.filter)
    const mask = node.css.mask ?? attrs.mask,
      clip = node.css["clip-path"] ?? attrs["clip-path"]
    if (view.window && paint.overflow !== "visible") clipped = intersect(clipped, view.window)
    function restrict(box: Rect | null): void {
      for (const ref of [clip, mask]) {
        if (!ref || ref === "none" || clipped === true) continue
        const target = tree.ids.get(ref.slice(5, -1))
        if (!target) {
          clipped = true
          return
        }
        inherited ??= inheritance(tree.root)
        clipped = intersect(clipped, clipBox(target, view, box, inherited.get(target) ?? {}))
      }
    }
    const container =
      tag === "use" || tag === "svg" || tag === "g" || tag === "symbol" || tag === "text" || tag === "tspan"
    if (!geometryOnly && container && (clip || mask)) restrict(null)
    const stableKey = prefix + node.meta.stableKey
    const href = attrs.href ?? attrs["xlink:href"]
    const record: SceneNode = {
      ...node.meta,
      stableKey,
      tag,
      ...(attrs.id && { id: attrs.id }),
      ...(attrs.class && { class: attrs.class }),
      ...(href && { href }),
      geometryBounds: null,
      strokeBounds: null,
      inkBounds: null,
      boundsKind: { geometry: "analytic", stroke: "analytic", ink: "analytic" },
    }
    nodes.push(record)
    const lines: Stroke[] = []
    const part: Parts = { order: nodes.length, last: nodes.length, layer, lines, geometry: [], ink: [] }
    parts.set(record, part)
    const size = (key: string, span: number) => local(original.attrs[key] ?? 0, span)
    const x = (key: string) => size(key, view.width)
    const y = (key: string) => size(key, view.height)
    const weight = radial(paint["stroke-width"] ?? 1, view) * scale
    const strokeCov = geometryOnly ? ({ kind: "empty" } as const) : coverage(paint, "stroke", tree, getInherited)
    const strokeOpacity =
      strokeCov.kind === "empty" ? 0 : strokeCov.kind === "full" ? (strokeCov.opaque ? 1 : 0.5) : undefined
    const outlined = strokeCov.kind !== "empty"
    const width = outlined ? weight : 0
    const miter =
      (paint["stroke-linejoin"] ?? "miter") === "miter" && Number(paint["stroke-miterlimit"] ?? 4) >= Math.SQRT2
    const points: Point[] = []
    placements.push({
      node,
      points,
      record,
      parent: parentKey,
      view,
      style: paint,
      strokeWidth: uniform && (outlined || record.strokeWidthLocked) ? weight : undefined,
    })
    function segment(start: Point, end: Point): void {
      if (start.x === end.x && start.y === end.y) return
      const line = { from: start, to: end, ...(uniform && { width }) }
      lines.push(line)
      const box = bounds(start.x, start.y, end.x, end.y)
      record.geometryBounds = union(record.geometryBounds, box)
      if (width > 0) record.strokeBounds = union(record.strokeBounds, strokeBounds(line, width))
    }
    function include(child: SceneNode, singleChild: boolean): void {
      const source = parts.get(child)
      if (!source) throw new Error("Missing child measurement.")
      part.members ??= []
      part.members.push(source)
      part.last = source.last
      if (part.members.length === 1 && source.opaque !== undefined) {
        part.opaque = source.opaque
        part.layer = source.layer
      } else delete part.opaque
      // A single rendered child supplies the complete shape set. A text node can add its own outline.
      if (tag === "use" || singleChild) {
        part.lines = source.lines
        part.geometry = source.geometry
        part.ink = source.ink
        if (source.projection) part.projection = source.projection
        if (source.outset !== undefined) part.outset = source.outset
      } else {
        for (const line of source.lines) lines.push(line)
        for (const key of ["geometry", "ink"] as const) {
          const shapes = source[key]
          if (!shapes) part[key] = undefined
          else for (const shape of shapes) part[key]?.push(shape)
        }
      }
      record.geometryBounds = union(record.geometryBounds, child.geometryBounds)
      record.strokeBounds = union(record.strokeBounds, child.strokeBounds)
      record.inkBounds = union(record.inkBounds, child.inkBounds)
      for (const key of ["geometry", "stroke", "ink"] as const)
        if (child.boundsKind[key] === "unknown") record.boundsKind[key] = "unknown"
    }
    if (tag === "use" || tag === "text" || tag === "tspan") points.push(apply(map, { x: x("x"), y: y("y") }))
    if (tag === "use" && href) {
      const target = tree.ids.get(href.slice(1))
      if (target) {
        const placement = { ...view, map: compose(map, translate(x("x"), y("y"))) }
        include(
          visit(target, stableKey + "/", stableKey, placement, paint, hidden, clipped, node, layer, filtered),
          true,
        )
      }
    } else if (tag === "svg" || tag === "g" || tag === "symbol") {
      const renderedChildren = node.children.filter(
        (child): child is Occurrence => child.kind === "element" && !nonRendered.has(child.tag),
      )
      const single = renderedChildren.length === 1
      for (const child of renderedChildren)
        include(visit(child, prefix, stableKey, view, paint, hidden, clipped, undefined, layer, filtered), single)
    } else {
      let shape: Shape | undefined
      let ellipse: Ellipse | undefined
      let compound = false
      if (tag === "path" && node.path) {
        for (const [index, { from, to, curve, start }] of node.path.segments.entries()) {
          if (index && start) compound = true
          if (index && !start && outlined) record.boundsKind.stroke = "unknown"
          if (!curve) segment(apply(map, from), apply(map, to))
          else {
            if (node.path.segments.length === 1)
              part.projection = {
                bounds: (axes) => curveBounds(from, to, curve, compose(axes, map)),
                pieces: (axes) => curvePieces(from, to, curve, compose(axes, map)),
              }
            record.geometryBounds = union(record.geometryBounds, curveBounds(from, to, curve, map))
            if (outlined) record.boundsKind.stroke = "unknown"
          }
        }
      } else if (tag === "polygon" || tag === "polyline") {
        const values = node.points ?? []
        let first: Point | undefined, previous: Point | undefined
        for (let i = 0; i < values.length; i += 2) {
          const px = values[i],
            py = values[i + 1]
          if (px === undefined || py === undefined) throw new TypeError("Expected coordinate pairs.")
          const point = apply(map, { x: px, y: py })
          points.push(point)
          first ??= point
          if (previous) segment(previous, point)
          previous = point
        }
        if (tag === "polygon" && first && previous) segment(previous, first)
        if (outlined && lines.length > 1) record.boundsKind.stroke = "unknown"
      } else if (tag === "line") {
        const start = apply(map, { x: x("x1"), y: y("y1") }),
          end = apply(map, { x: x("x2"), y: y("y2") })
        points.push(start, end)
        segment(start, end)
      } else if (tag === "rect" || tag === "circle" || tag === "ellipse") {
        if (tag === "rect") {
          const left = x("x"),
            top = y("y"),
            right = left + x("width"),
            bottom = top + y("height")
          const corners = [
            { x: left, y: top },
            { x: right, y: top },
            { x: right, y: bottom },
            { x: left, y: bottom },
          ].map((p) => apply(map, p))
          points.push(...corners)
          const rxRaw = attrs.rx === undefined ? y("ry") : x("rx"),
            ryRaw = attrs.ry === undefined ? rxRaw : y("ry")
          const crx = Math.min(Math.max(0, rxRaw), (right - left) / 2),
            cry = Math.min(Math.max(0, ryRaw), (bottom - top) / 2)
          const rounded = crx > 0 && cry > 0
          if (rounded) {
            points.push(apply(map, { x: left + crx, y: top }), apply(map, { x: left, y: top + cry }))
          }
          if (!(right > left && bottom > top)) return record
          if ((a * b || c * d) && rounded) {
            const arc: Arc = { kind: "arc", rx: crx, ry: cry, angle: 0, large: false, sweep: true }
            const r = right - crx,
              l = left + crx,
              t = top + cry,
              bt = bottom - cry
            const arcs: [Point, Point][] = [
              [
                { x: r, y: top },
                { x: right, y: t },
              ],
              [
                { x: right, y: bt },
                { x: r, y: bottom },
              ],
              [
                { x: l, y: bottom },
                { x: left, y: bt },
              ],
              [
                { x: left, y: t },
                { x: l, y: top },
              ],
            ]
            for (const [from, to] of arcs)
              record.geometryBounds = union(record.geometryBounds, curveBounds(from, to, arc, map))
          } else {
            for (const p of corners) record.geometryBounds = union(record.geometryBounds, { ...p, width: 0, height: 0 })
            if (!rounded && a * d !== b * c) shape = polygon(corners)
          }
        } else {
          const radius = radial(original.attrs.r ?? 0, view)
          const rx = tag === "circle" ? radius : x("rx"),
            ry = tag === "circle" ? radius : y("ry")
          const localCenter = { x: x("cx"), y: y("cy") }
          const center = apply(map, localCenter)
          points.push(
            center,
            apply(map, { ...localCenter, x: localCenter.x + rx }),
            apply(map, { ...localCenter, y: localCenter.y + ry }),
          )
          if (!(rx > 0 && ry > 0)) return record
          const oval = { center: localCenter, rx, ry }
          ellipse = oval
          const box = ellipseBounds(oval, map, center)
          record.geometryBounds = box
          if (uniform && rx === ry && box.width > 0) shape = { center, radius: box.width / 2 }
          else
            part.projection = {
              bounds: (axes) => ellipseBounds(oval, compose(axes, map)),
              pieces: (axes) => ellipsePieces(oval, compose(axes, map)),
              inside: (point) => {
                const dx = point.x - center.x,
                  dy = point.y - center.y
                return hypot((d * dx - c * dy) / rx, (a * dy - b * dx) / ry) < Math.abs(a * d - b * c)
              },
            }
        }
        const box = record.geometryBounds
        if (box && outlined && width > 0) {
          let outset = width / 2
          if (tag === "rect" && (a * b || c * d)) {
            // Project the outer corner onto either axis of a uniformly scaled rotation.
            if (shape && miter && uniform) outset *= (Math.abs(a) + Math.abs(c)) / scale
            else record.boundsKind.stroke = "unknown"
          }
          record.strokeBounds = {
            x: box.x - outset,
            y: box.y - outset,
            width: box.width + 2 * outset,
            height: box.height + 2 * outset,
          }
        }
      } else {
        record.boundsKind.geometry = "unknown"
        if (tag === "text" || tag === "tspan") {
          for (const child of node.children)
            if (child.kind === "element" && child.tag === "tspan")
              include(visit(child, prefix, stableKey, view, paint, hidden, clipped, undefined, layer, filtered), false)
        }
      }
      if (!geometryOnly) {
        const dash = paint["stroke-dasharray"]
        let pattern = width > 0 && dash && dash !== "none" ? dash.split(/[\s,]+/).map(Number) : []
        if (pattern.length && pattern.every((n) => n === 0)) pattern = []
        const butt = (paint["stroke-linecap"] ?? "butt") === "butt"
        const painted =
          !butt || !pattern.length || pattern.length % 2 === 1 || pattern.some((n, i) => i % 2 === 0 && n > 0)
        if ((outlined && !uniform) || !Number.isFinite(width) || (width > 0 && lines.length && !butt))
          record.boundsKind.stroke = "unknown"
        if (lines.length && !node.path?.segments.some((edge) => edge.curve)) {
          const closed = tag === "polygon" || !!node.path?.closed
          const evenodd = paint["fill-rule"] === "evenodd"
          if (compound && closed) shape = contours([{ edges: lines, closed, evenodd }])
          else if (!compound || !node.path?.segments.some((edge) => edge.command === "Z"))
            shape = { edges: lines, closed, evenodd }
        }
        if (record.geometryBounds) part.geometry = shape ? [shape] : undefined
        let stroke: Shape | undefined
        if (!painted) {
          record.strokeBounds = null
          record.boundsKind.stroke = "analytic"
        } else if (pattern.length && shape && "center" in shape && butt && record.boundsKind.stroke === "analytic") {
          const box = circleDashes(shape, map, width, pattern, scale, dashBudget)
          if (box === undefined) record.boundsKind.stroke = "unknown"
          else record.strokeBounds = box
        } else if (pattern.length && record.boundsKind.stroke === "analytic") {
          const runs =
            lines.length === 1 ? dashed({ edges: lines, closed: false }, pattern, scale, dashBudget)?.runs : undefined
          if (!runs) record.boundsKind.stroke = "unknown"
          else {
            const edges = runs.flatMap((run) => run.edges)
            record.strokeBounds = null
            for (const edge of edges) record.strokeBounds = union(record.strokeBounds, strokeBounds(edge, width))
            stroke = { edges, closed: false }
          }
        }
        hidden ||= paint.visibility === "hidden"
        if (!container && (clip || mask))
          restrict(record.boundsKind.geometry === "analytic" ? record.geometryBounds : null)
        if (typeof clipped !== "boolean" && (!clipped.width || !clipped.height)) hidden = true
        if (hidden || !painted || width === 0) for (const line of lines) line.width = 0
        if (!hidden) {
          const fillCov = coverage(paint, "fill", tree, getInherited)
          const fillOpacity =
            fillCov.kind === "empty" ? 0 : fillCov.kind === "full" ? (fillCov.opaque ? 1 : 0.5) : undefined
          const hasFillArea = !lines.length || hasArea(node.path?.segments ?? lines)
          const filled = fillCov.kind !== "empty" && hasFillArea
          const fillUncertain = fillCov.kind === "uncertain" && hasFillArea
          const strokeUncertain = strokeCov.kind === "uncertain" && painted && width > 0
          const hasInk = filled || (painted && width > 0)
          const channels = []
          if (filled) channels.push(fillOpacity)
          if (painted && width > 0) channels.push(strokeOpacity)
          if (channels.every((value) => value !== undefined && value < 1)) part.opaque = false
          else if (channels.every((value) => value === 1)) part.opaque = true
          record.inkBounds = union(record.strokeBounds, filled ? record.geometryBounds : null)
          if (record.inkBounds && record.boundsKind.stroke === "analytic") {
            part.ink = stroke
              ? ink(stroke, false, width, false)
              : shape &&
                  !(pattern.length && painted) &&
                  !(filled && compound && !node.path?.closed) &&
                  !(tag === "rect" && width > 0 && !miter)
                ? ink(shape, filled, painted ? width : 0, tag === "rect")
                : undefined
          }
          const known = record.boundsKind.geometry === "analytic" && record.boundsKind.stroke === "analytic"
          const inkClip = effectiveClip(clipped, known ? record.inkBounds : null)
          const crop =
            typeof inkClip === "object" && known ? clipInk(part.ink, inkClip, filled, painted ? width : 0) : undefined
          if (known && !inkClip && filled && !pattern.length && part.projection?.inside) part.outset = width / 2
          if (crop) {
            record.inkBounds = crop.box
            part.ink = crop.visible
          } else if (inkClip && record.inkBounds) record.boundsKind.ink = "unknown"
          if (fillUncertain || strokeUncertain || (filtered && hasInk)) {
            record.boundsKind.ink = "unknown"
            delete part.opaque
          }
          if ((filled || width > 0) && (record.geometryBounds || record.boundsKind.geometry === "unknown"))
            marks.push({
              stableKey,
              path: node.path,
              map,
              scale: uniform ? scale : undefined,
              paint,
              width,
              painted: crop?.stroke ?? painted,
              paintKnown: (!inkClip || !!crop) && !(filtered && hasInk) && !fillUncertain && !strokeUncertain,
              inkClipped: !!inkClip,
              ...(fillUncertain && { fillUncertain: true }),
              ...(strokeUncertain && { strokeUncertain: true }),
              pattern,
              filled: crop?.fill ?? filled,
              clip: effectiveClip(clipped, record.boundsKind.geometry === "analytic" ? record.geometryBounds : null),
              shape,
              ellipse,
            })
        }
      }
    }
    const box = record.geometryBounds
    if (
      box &&
      !(Number.isFinite(box.x) && Number.isFinite(box.y) && Number.isFinite(box.width) && Number.isFinite(box.height))
    )
      record.boundsKind.geometry = "unknown"
    if (record.boundsKind.geometry === "unknown") {
      delete part.projection
      part.geometry = undefined
      record.geometryBounds = null
      record.boundsKind.stroke = "unknown"
    }
    if (record.boundsKind.stroke === "unknown") {
      record.strokeBounds = null
      record.boundsKind.ink = "unknown"
    }
    if (hidden) record.boundsKind.ink = "analytic"
    if (mask && mask !== "none") delete part.opaque
    if (record.boundsKind.ink === "unknown") {
      record.inkBounds = null
      part.ink = undefined
    }
    return record
  }
  const document = visit(subject, "", null, space, {})
  return { document, nodes, placements, parts, marks }
}

/** Infer the sheet from the SVG document unless the host supplies a Canvas. */
export function Scene(input: Document | PreRender, canvasOverride?: Canvas): Scene {
  const tree = "root" in input ? input : preRender(input)
  const canvas = canvasOverride ?? canvasOf(tree.original)
  const root = viewport(tree.root, canvas)
  const sheet = coordinates(canvas, root.map)
  let measured: ReturnType<typeof measureSubtree> | undefined
  let index: Map<string, Placement> | undefined
  let pathApi: ReturnType<typeof paths> | undefined
  let spatialApi: Spatial | undefined
  let handleList: readonly HandleDescriptor[] | undefined
  let totals: Inventory | undefined
  const boxes = new Map<string, Readonly<Rect>>()
  let docs: Scene["doc"] | undefined
  function full() {
    measured ??= measureSubtree(tree, tree.root, root)
    return measured
  }
  function lookup(key: string) {
    index ??= new Map(full().placements.map((p) => [p.record.stableKey, p]))
    return index.get(key)
  }
  function getSpatial() {
    const data = full()
    spatialApi ??= spatial(canvas, data.nodes, data.parts)
    return spatialApi
  }
  const path: ReturnType<typeof paths> = (stableKey, options) => {
    pathApi ??= paths(lookup)
    return pathApi(stableKey, options)
  }
  const localBounds: Scene["localBounds"] = (selector, { slant = 0 } = {}) => {
    if (!Number.isFinite(slant) || Math.abs(slant) >= 90)
      throw new RangeError("Slant must be between -90 and 90 degrees.")
    const subject = selector.startsWith("#") && tree.ids.get(selector.slice(1))
    if (!subject) throw new RangeError(`Unknown definition: ${selector}`)
    const key = `${slant}:${selector}`
    const cached = boxes.get(key)
    if (cached) return cached
    // Shear the curves before finding extrema. Shearing their enclosing box overestimates the width.
    const map: Affine = [1, 0, tan(slant), 1, 0, 0]
    const { geometryBounds } = measureSubtree(
      tree,
      subject,
      { width: root.width, height: root.height, map },
      true,
    ).document
    if (!geometryBounds) throw new RangeError(`No analytic geometry for ${selector}`)
    const box = Object.freeze({ ...geometryBounds })
    boxes.set(key, box)
    return box
  }
  const result: Scene = {
    unit: "mm",
    canvas: sheet,
    doc(key) {
      docs ??= documents(tree, full().placements)
      return docs(key)
    },
    localBounds,
    localSize(selector, { slant = 0, precision } = {}) {
      if (precision !== undefined && (!Number.isInteger(precision) || precision < 0 || precision > 100))
        throw new RangeError("Expected 0 to 100 decimal places.")
      const { width, height } = localBounds(selector, { slant })
      if (precision === undefined) return { width, height }
      return { width: round(width, precision), height: round(height, precision) }
    },
    get handles() {
      return (handleList ??= descriptors(tree, root))
    },
    snapshot: (fingerprints = {}) => snapshot(tree, sheet, full().placements, fingerprints),
    path,
    inspectPath: (query) => inspectPath(full().placements, lookup, path, query),
    get nodes() {
      return full().nodes
    },
    inventory() {
      const data = full()
      totals ??= inventory(data.marks, data.document, clearance(canvas, data.document.inkBounds, canvas.trim))
      const { plotter, laser, print } = totals
      const { swatches, inkBounds } = print
      return {
        unit: "mm",
        plotter: { ...plotter },
        laser: { ...laser },
        print: {
          ...print,
          swatches: Array.isArray(swatches) ? [...swatches] : swatches,
          inkBounds: inkBounds && inkBounds !== "incomplete" ? { ...inkBounds } : inkBounds,
        },
      }
    },
    ink: () =>
      full().marks.map(({ stableKey, filled, inkClipped, fillUncertain, strokeUncertain, width, scale, painted }) => ({
        stableKey,
        filled,
        clipped: inkClipped || !!fillUncertain,
        ...(painted &&
          width > 0 && {
            strokeWidth: scale === undefined || inkClipped || strokeUncertain || !Number.isFinite(width) ? null : width,
          }),
      })),
    select: (selector) => getSpatial().select(selector),
    subtree: (selector) => getSpatial().subtree(selector),
    distance: (a, b, basis) => getSpatial().distance(a, b, basis),
    contains: (a, b) => getSpatial().contains(a, b),
    occluded: (a, b) => getSpatial().occluded(a, b),
    overlaps: (a, b) => getSpatial().overlaps(a, b),
    pitch: (selector, basis) => getSpatial().pitch(selector, basis),
    aligned: (selector, axis, tolerance) => getSpatial().aligned(selector, axis, tolerance),
    spacing: (selector, axis) => getSpatial().spacing(selector, axis),
    clearance: (selector, box, basis) => getSpatial().clearance(selector, box, basis),
  }
  trees.set(result, tree)
  tracers.set(result, (stableKey) => {
    const byKey = new Map(full().placements.map((item) => [item.record.stableKey, item]))
    const target = byKey.get(stableKey)
    if (!target) return undefined
    const ancestors = []
    let current = target.parent
    while (current) {
      const parent = byKey.get(current)
      if (!parent) throw new RangeError("Missing parent occurrence.")
      const { stableKey: key, tag, href, source } = parent.record
      ancestors.push({ stableKey: key, tag, href, localToMm: [...parent.view.map], source })
      current = parent.parent
    }
    return { node: occurrence(target), ancestors: ancestors.toReversed() }
  })
  return result
}
