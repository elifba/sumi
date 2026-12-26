import { arcAxes, asCubic } from "../geometry/curve.js"
import type { Occurrence, PreRender } from "../core/index.js"
import { paintServers, resources } from "./hash.js"
import { apply, type Point, type Affine, type Line, type Arc, type Bezier } from "../geometry/index.js"
import type { SceneNode } from "./measure.js"
import type { ComputedPaint } from "./paint.js"
import { type Fingerprints, type SceneSnapshot, type SnapshotNode } from "./schema.js"
import type { SceneCanvas } from "../canvas/coordinates.js"
import type { Viewport } from "./transform.js"

export type Placement = {
  record: SceneNode
  parent: string | null
  node: Occurrence
  view: Viewport
  points: readonly Point[]
  style: ComputedPaint
  strokeWidth: number | undefined
}

export function project({ from, to, curve }: Line & { curve?: Arc | Bezier }, map: Affine) {
  const edge = { from: apply(map, from), to: apply(map, to) }
  if (!curve) return edge
  if (curve.kind !== "arc") {
    const { first, last } = asCubic(from, to, curve)
    return { ...edge, bezier: { first: apply(map, first), last: apply(map, last) } }
  }
  const { center, u, v } = arcAxes(from, to, curve, map)
  return { ...edge, arc: { center, u, v, large: curve.large, sweep: curve.sweep } }
}

export function occurrence(placement: Placement): SnapshotNode {
  const {
    node,
    record,
    parent,
    style,
    view: { map },
    strokeWidth,
  } = placement
  const segments = node.path?.segments.map((segment) => ({
    command: segment.command,
    start: !!segment.start,
    ...project(segment, map),
  }))
  const result: SnapshotNode = {
    ...record,
    parent,
    localToMm: [...map],
    style: { ...style },
    points: placement.points.map((p) => ({ ...p })),
    boundsKind: { ...record.boundsKind },
    geometryBounds: record.geometryBounds && { ...record.geometryBounds },
    strokeBounds: record.strokeBounds && { ...record.strokeBounds },
    inkBounds: record.inkBounds && { ...record.inkBounds },
    ...(record.source && { source: { ...record.source } }),
    ...(node.tag === "path" && { segments: segments ?? [] }),
    ...(strokeWidth !== undefined && { strokeWidth }),
  }
  if (node.tag === "text" || node.tag === "tspan")
    result.text = node.children
      .map((child) => (child.kind === "text" || child.kind === "cdata" ? child.text : ""))
      .join("")
  for (const key of ["mask", "clip-path", "filter"]) {
    const value = node.css[key] ?? node.attrs[key]
    if (value !== undefined) result.style[key] = value
  }
  return result
}

export function snapshot(
  tree: PreRender,
  canvas: SceneCanvas,
  placements: readonly Placement[],
  { sourceSha256, inputsSha256 }: Fingerprints,
): SceneSnapshot {
  const { unit, origin, margin, inner, trim, bleed, localToMm, mmToLocal, mmToPDF, pdfToMm } = canvas
  const viewBox = placements[0]?.node.viewBox
  const nodes = placements.map(occurrence)
  const servers = paintServers(tree, nodes)
  const refs = resources(tree, nodes)
  return {
    schemaVersion: "sumi.scene/1",
    unit: "mm",
    canvas: {
      unit,
      origin,
      margin,
      ...(canvas.scale !== 1 && { scale: canvas.scale }),
      inner,
      trim,
      bleed,
      localToMm,
      mmToLocal,
      mmToPDF,
      pdfToMm,
      ...(viewBox && { viewBox: [...viewBox] }),
    },
    nodes,
    ...(servers && { paintServers: servers }),
    ...(refs && { resources: refs }),
    ...(sourceSha256 !== undefined && { sourceSha256 }),
    ...(inputsSha256 !== undefined && { inputsSha256 }),
  }
}
