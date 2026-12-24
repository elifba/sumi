import { hypot } from "../math/finite.js"
import { round, tan } from "../math/index.js"
import { canvasOf } from "./sheet.js"
import { clearance, spatial, type Spatial } from "./spatial.js"
import { paths } from "./path.js"
import { inspectPath, type PathQuery, type PathResult } from "./query.js"
import { documents, type ScopedDoc } from "./doc.js"
import type { Canvas } from "../canvas/index.js"
import { preRender, type NodeMeta, type Occurrence, type PreRender, type Document } from "../core/index.js"
import { coordinates, type SceneCanvas } from "../canvas/placement.js"
import { clipBox, local, descend, intersect, viewport, type Viewport } from "./transform.js"
import {
  apply,
  compose,
  translate,
  curveBounds,
  type Affine,
  type Circle,
  type Ellipse,
  type Line,
  type Point,
  type Rect,
} from "../geometry/index.js"
import { dashed, inventory, type Mark, type Inventory } from "./inventory.js"
import { appearance, inheritance, opacity, type Appearance } from "./paint.js"
import { snapshot, type Placement } from "./snapshot.js"
import { descriptors, type HandleDescriptor } from "./handle.js"
import type { Fingerprints, SceneSnapshot } from "./schema.js"
import { clipInk, contours, hasArea, polygon, ink, type Shape, type Projection } from "./contact.js"
import { bounds, union, type Box } from "./bounds.js"
import { curvePieces, ellipsePieces } from "../geometry/projection.js"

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
  geometryBboxMm: Box | null
  strokeBboxMm: Box | null
  inkBboxMm: Box | null
  bboxKind: Record<"geometry" | "stroke" | "ink", "analytic" | "unknown">
}
export type Scene = Spatial &
  Readonly<{
    isFor: (tree: PreRender) => boolean
    canvas: SceneCanvas
    handles: readonly HandleDescriptor[]
    nodes: readonly SceneNode[]
    /** Read an occurrence in trim-relative millimeters. Use space "local" for the original path coordinates. */
    path: ReturnType<typeof paths>
    inspectPath: (query: PathQuery) => PathResult
    doc: (stableKey?: string) => ScopedDoc[]
    /** Measure a definition by ID in source units, before placement. */
    bbox: (selector: string, options?: { slant?: number }) => Readonly<Rect>
    /** Width and height of a definition in the same source units as bbox. */
    size: (
      selector: string,
      options?: { slant?: number; decimals?: number },
    ) => Readonly<{ width: number; height: number }>
    inventory: () => Inventory
    ink: () => readonly Readonly<{
      stableKey: string
      filled: boolean
      clipped: boolean
      strokeWidthMm?: number | null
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

function effectiveClip(clip: Rect | boolean, box: Box | null): Rect | boolean {
  if (typeof clip === "boolean" || !box) return clip
  const right = clip.x + clip.width,
    bottom = clip.y + clip.height
  if (box.x >= clip.x && box.y >= clip.y && box.x + box.w <= right && box.y + box.h <= bottom) return false
  if (box.x > right || box.y > bottom || box.x + box.w < clip.x || box.y + box.h < clip.y)
    return { x: 0, y: 0, width: 0, height: 0 }
  return clip
}

function strokeBounds({ from, to }: Line, width: number): Box {
  const box = bounds(from.x, from.y, to.x, to.y)
  const scale = width / (2 * hypot(box.w, box.h))
  const dx = box.h * scale,
    dy = box.w * scale
  return { x: box.x - dx, y: box.y - dy, w: box.w + 2 * dx, h: box.h + 2 * dy }
}

function circleDashes(
  { center, radius }: Circle,
  map: Affine,
  width: number,
  pattern: readonly number[],
  scale: number,
  budget: { remaining: number },
): Box | null | undefined {
  if (width > 2 * radius) return
  const [a, b, c, d] = map
  const turn = 2 * Math.PI
  const axis = { from: { x: 0, y: 0 }, to: { x: turn * radius, y: 0 } }
  const strokes = dashed({ edges: [axis], closed: true }, pattern, scale, budget)
  if (!strokes) return
  const start = Math.atan2(b, a)
  const direction = a * d - b * c < 0 ? -1 : 1
  let box: Box | null = null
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

function measureSubtree(tree: PreRender, subject: Occurrence, space: Viewport, geometryOnly = false) {
  const nodes: SceneNode[] = []
  const placements: Placement[] = []
  const parts = new Map<SceneNode, Parts>()
  const marks: Mark[] = []
  let inherited: Map<Occurrence, Appearance> | undefined
  const dashBudget = { remaining: 200000 }
  const styles = new Map<Occurrence, { parent: Appearance; paint: Appearance }>()
  function resolvePaint(node: Occurrence, parent: Appearance, instance: boolean) {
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
    parent: Appearance,
    hidden = false,
    clipped: boolean | Rect = false,
    use?: Occurrence,
    layer = 0,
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
    const mask = node.css.mask ?? attrs.mask,
      clip = node.css["clip-path"] ?? attrs["clip-path"]
    if (view.window && paint.overflow !== "visible") clipped = intersect(clipped, view.window)
    function restrict(box: Box | null): void {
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
      geometryBboxMm: null,
      strokeBboxMm: null,
      inkBboxMm: null,
      bboxKind: { geometry: "analytic", stroke: "analytic", ink: "analytic" },
    }
    nodes.push(record)
    const lines: Stroke[] = []
    const part: Parts = { order: nodes.length, last: nodes.length, layer, lines, geometry: [], ink: [] }
    parts.set(record, part)
    const size = (key: string, span: number) => local(original.attrs[key] ?? 0, span)
    const x = (key: string) => size(key, view.width)
    const y = (key: string) => size(key, view.height)
    const weight = radial(paint["stroke-width"] ?? 1, view) * scale
    const strokeOpacity = geometryOnly ? 0 : opacity(paint, "stroke")
    const outlined = strokeOpacity !== 0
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
      strokeWidthMm: uniform && (outlined || record.strokeWidthLocked) ? weight : undefined,
    })
    function segment(start: Point, end: Point): void {
      if (start.x === end.x && start.y === end.y) return
      const line = { from: start, to: end, ...(uniform && { width }) }
      lines.push(line)
      const box = bounds(start.x, start.y, end.x, end.y)
      record.geometryBboxMm = union(record.geometryBboxMm, box)
      if (width > 0) record.strokeBboxMm = union(record.strokeBboxMm, strokeBounds(line, width))
    }
    function include(child: SceneNode): void {
      const source = parts.get(child)
      if (!source) throw new Error("Missing child measurement.")
      part.members ??= []
      part.members.push(source)
      part.last = source.last
      if (part.members.length === 1 && source.opaque !== undefined) {
        part.opaque = source.opaque
        part.layer = source.layer
      } else delete part.opaque
      // A single child supplies the complete shape set. A text node can add its own outline.
      if (tag === "use" || ((tag === "g" || tag === "svg" || tag === "symbol") && node.children.length === 1)) {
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
      record.geometryBboxMm = union(record.geometryBboxMm, child.geometryBboxMm)
      record.strokeBboxMm = union(record.strokeBboxMm, child.strokeBboxMm)
      record.inkBboxMm = union(record.inkBboxMm, child.inkBboxMm)
      for (const key of ["geometry", "stroke", "ink"] as const)
        if (child.bboxKind[key] === "unknown") record.bboxKind[key] = "unknown"
    }
    if (tag === "use" || tag === "text" || tag === "tspan") points.push(apply(map, { x: x("x"), y: y("y") }))
    if (tag === "use" && href) {
      const target = tree.ids.get(href.slice(1))
      if (target) {
        const placement = { ...view, map: compose(map, translate(x("x"), y("y"))) }
        include(visit(target, stableKey + "/", stableKey, placement, paint, hidden, clipped, node, layer))
      }
    } else if (tag === "svg" || tag === "g" || tag === "symbol") {
      for (const child of node.children)
        if (
          child.kind === "element" &&
          ![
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
          ].includes(child.tag)
        )
          include(visit(child, prefix, stableKey, view, paint, hidden, clipped, undefined, layer))
    } else {
      let shape: Shape | undefined
      let ellipse: Ellipse | undefined
      let compound = false
      if (tag === "path" && node.path) {
        for (const [index, { from, to, curve, start }] of node.path.segments.entries()) {
          if (index && start) compound = true
          if (index && !start && outlined) record.bboxKind.stroke = "unknown"
          if (!curve) segment(apply(map, from), apply(map, to))
          else {
            if (node.path.segments.length === 1)
              part.projection = {
                bounds: (axes) => curveBounds(from, to, curve, compose(axes, map)),
                pieces: (axes) => curvePieces(from, to, curve, compose(axes, map)),
              }
            const { x: left, y: top, width: w, height: h } = curveBounds(from, to, curve, map)
            record.geometryBboxMm = union(record.geometryBboxMm, { x: left, y: top, w, h })
            if (outlined) record.bboxKind.stroke = "unknown"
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
        if (outlined && lines.length > 1) record.bboxKind.stroke = "unknown"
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
          const rx = attrs.rx === undefined ? y("ry") : x("rx"),
            ry = attrs.ry === undefined ? rx : y("ry")
          const rounded = rx > 0 && ry > 0
          if (rounded) {
            points.push(
              apply(map, { x: left + Math.min(rx, (right - left) / 2), y: top }),
              apply(map, { x: left, y: top + Math.min(ry, (bottom - top) / 2) }),
            )
          }
          if (!(right > left && bottom > top)) return record
          for (const p of corners) record.geometryBboxMm = union(record.geometryBboxMm, { ...p, w: 0, h: 0 })
          if (!rounded && a * d !== b * c) shape = polygon(corners)
          if ((a * b || c * d) && rounded) record.bboxKind.geometry = "unknown"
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
          record.geometryBboxMm = { x: box.x, y: box.y, w: box.width, h: box.height }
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
        const box = record.geometryBboxMm
        if (box && outlined && width > 0) {
          let outset = width / 2
          if (tag === "rect" && (a * b || c * d)) {
            // Project the outer corner onto either axis of a uniformly scaled rotation.
            if (shape && miter && uniform) outset *= (Math.abs(a) + Math.abs(c)) / scale
            else record.bboxKind.stroke = "unknown"
          }
          record.strokeBboxMm = { x: box.x - outset, y: box.y - outset, w: box.w + 2 * outset, h: box.h + 2 * outset }
        }
      } else {
        record.bboxKind.geometry = "unknown"
        if (tag === "text" || tag === "tspan") {
          for (const child of node.children)
            if (child.kind === "element" && child.tag === "tspan")
              include(visit(child, prefix, stableKey, view, paint, hidden, clipped, undefined, layer))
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
          record.bboxKind.stroke = "unknown"
        if (lines.length && !node.path?.segments.some((edge) => edge.curve)) {
          const closed = tag === "polygon" || !!node.path?.closed
          const evenodd = paint["fill-rule"] === "evenodd"
          if (compound && closed) shape = contours([{ edges: lines, closed, evenodd }])
          else if (!compound || !node.path?.segments.some((edge) => edge.command === "Z"))
            shape = { edges: lines, closed, evenodd }
        }
        if (record.geometryBboxMm) part.geometry = shape ? [shape] : undefined
        let stroke: Shape | undefined
        if (!painted) {
          record.strokeBboxMm = null
          record.bboxKind.stroke = "analytic"
        } else if (pattern.length && shape && "center" in shape && butt && record.bboxKind.stroke === "analytic") {
          const box = circleDashes(shape, map, width, pattern, scale, dashBudget)
          if (box === undefined) record.bboxKind.stroke = "unknown"
          else record.strokeBboxMm = box
        } else if (pattern.length && record.bboxKind.stroke === "analytic") {
          const runs =
            lines.length === 1 ? dashed({ edges: lines, closed: false }, pattern, scale, dashBudget)?.runs : undefined
          if (!runs) record.bboxKind.stroke = "unknown"
          else {
            const edges = runs.flatMap((run) => run.edges)
            record.strokeBboxMm = null
            for (const edge of edges) record.strokeBboxMm = union(record.strokeBboxMm, strokeBounds(edge, width))
            stroke = { edges, closed: false }
          }
        }
        hidden ||= paint.visibility === "hidden"
        if (!container && (clip || mask))
          restrict(record.bboxKind.geometry === "analytic" ? record.geometryBboxMm : null)
        if (typeof clipped !== "boolean" && (!clipped.width || !clipped.height)) hidden = true
        if (hidden || !painted || width === 0) for (const line of lines) line.width = 0
        if (!hidden) {
          const fillOpacity = opacity(paint, "fill")
          const filled = fillOpacity !== 0 && (!lines.length || hasArea(node.path?.segments ?? lines))
          const channels = []
          if (filled) channels.push(fillOpacity)
          if (painted && width > 0) channels.push(strokeOpacity)
          if (channels.every((value) => value !== undefined && value < 1)) part.opaque = false
          else if (channels.every((value) => value === 1)) part.opaque = true
          record.inkBboxMm = union(record.strokeBboxMm, filled ? record.geometryBboxMm : null)
          if (record.inkBboxMm && record.bboxKind.stroke === "analytic") {
            part.ink = stroke
              ? ink(stroke, false, width, false)
              : shape &&
                  !(pattern.length && painted) &&
                  !(filled && compound && !node.path?.closed) &&
                  !(tag === "rect" && width > 0 && !miter)
                ? ink(shape, filled, painted ? width : 0, tag === "rect")
                : undefined
          }
          const known = record.bboxKind.geometry === "analytic" && record.bboxKind.stroke === "analytic"
          const inkClip = effectiveClip(clipped, known ? record.inkBboxMm : null)
          const crop =
            typeof inkClip === "object" && known ? clipInk(part.ink, inkClip, filled, painted ? width : 0) : undefined
          if (known && !inkClip && filled && !pattern.length && part.projection?.inside) part.outset = width / 2
          if (crop) {
            record.inkBboxMm = crop.box
            part.ink = crop.visible
          } else if (inkClip && record.inkBboxMm) record.bboxKind.ink = "unknown"
          if ((filled || width > 0) && (record.geometryBboxMm || record.bboxKind.geometry === "unknown"))
            marks.push({
              stableKey,
              path: node.path,
              map,
              scale: uniform ? scale : undefined,
              paint,
              width,
              painted: crop?.stroke ?? painted,
              paintKnown: !inkClip || !!crop,
              inkClipped: !!inkClip,
              pattern,
              filled: crop?.fill ?? filled,
              clip: effectiveClip(clipped, record.bboxKind.geometry === "analytic" ? record.geometryBboxMm : null),
              shape,
              ellipse,
            })
        }
      }
    }
    const box = record.geometryBboxMm
    if (box && !(Number.isFinite(box.x) && Number.isFinite(box.y) && Number.isFinite(box.w) && Number.isFinite(box.h)))
      record.bboxKind.geometry = "unknown"
    if (record.bboxKind.geometry === "unknown") {
      delete part.projection
      part.geometry = undefined
      record.geometryBboxMm = null
      record.bboxKind.stroke = "unknown"
    }
    if (record.bboxKind.stroke === "unknown") {
      record.strokeBboxMm = null
      record.bboxKind.ink = "unknown"
    }
    if (hidden) record.bboxKind.ink = "analytic"
    if (mask && mask !== "none") delete part.opaque
    if (record.bboxKind.ink === "unknown") {
      record.inkBboxMm = null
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
  const { document, nodes, placements, parts, marks } = measureSubtree(tree, tree.root, root)
  let index: Map<string, Placement> | undefined
  function lookup(key: string) {
    index ??= new Map(placements.map((p) => [p.record.stableKey, p]))
    return index.get(key)
  }
  const path = paths(lookup)
  let totals: Inventory | undefined
  const boxes = new Map<string, Readonly<Rect>>()
  let docs: Scene["doc"] | undefined
  const bbox: Scene["bbox"] = (selector, { slant = 0 } = {}) => {
    if (!Number.isFinite(slant) || Math.abs(slant) >= 90)
      throw new RangeError("Slant must be between -90 and 90 degrees.")
    const subject = selector.startsWith("#") && tree.ids.get(selector.slice(1))
    if (!subject) throw new RangeError(`Unknown definition: ${selector}`)
    const key = `${slant}:${selector}`
    const cached = boxes.get(key)
    if (cached) return cached
    // Shear the curves before finding extrema. Shearing their enclosing box overestimates the width.
    const map: Affine = [1, 0, tan(slant), 1, 0, 0]
    const { geometryBboxMm } = measureSubtree(
      tree,
      subject,
      { width: root.width, height: root.height, map },
      true,
    ).document
    if (!geometryBboxMm) throw new RangeError(`No analytic geometry for ${selector}`)
    const { x, y, w: width, h: height } = geometryBboxMm
    const box = Object.freeze({ x, y, width, height })
    boxes.set(key, box)
    return box
  }
  return {
    canvas: sheet,
    doc(key) {
      docs ??= documents(tree, placements)
      return docs(key)
    },
    bbox,
    size(selector, { slant = 0, decimals } = {}) {
      if (decimals !== undefined && (!Number.isInteger(decimals) || decimals < 0 || decimals > 100))
        throw new RangeError("Expected 0 to 100 decimal places.")
      const { width, height } = bbox(selector, { slant })
      if (decimals === undefined) return { width, height }
      return { width: round(width, decimals), height: round(height, decimals) }
    },
    handles: descriptors(tree, root),
    isFor: (other) => tree.root.original === other.root.original && tree.precision === other.precision,
    snapshot: (fingerprints = {}) => snapshot(tree, sheet, placements, fingerprints),
    path,
    inspectPath: (query) => inspectPath(placements, lookup, path, query),
    nodes,
    inventory() {
      totals ??= inventory(marks, document, clearance(canvas, document.inkBboxMm, canvas.trim))
      const { plotter, laser, print } = totals
      const { swatches, inkBoundsMm } = print
      return {
        plotter: { ...plotter },
        laser: { ...laser },
        print: {
          ...print,
          swatches: Array.isArray(swatches) ? [...swatches] : swatches,
          inkBoundsMm: inkBoundsMm && inkBoundsMm !== "incomplete" ? { ...inkBoundsMm } : inkBoundsMm,
        },
      }
    },
    ink: () =>
      marks.map(({ stableKey, filled, inkClipped, width, scale, painted }) => ({
        stableKey,
        filled,
        clipped: inkClipped,
        ...(painted &&
          width > 0 && { strokeWidthMm: scale === undefined || inkClipped || !Number.isFinite(width) ? null : width }),
      })),
    ...spatial(canvas, nodes, parts),
  }
}
