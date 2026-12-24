import { arcAxes, asCubic } from "../geometry/curve.js"
import type { Occurrence, PreRender } from "../core/index.js"
import { paintServers } from "./hash.js"
import { apply, type Point, type Affine, type Line, type Arc, type Bezier } from "../geometry/index.js"
import type { SceneNode } from "./measure.js"
import type { Appearance } from "./paint.js"
import { decodeScene, type Fingerprints, type SceneSnapshot, type SnapshotNode } from "./schema.js"
import type { SceneCanvas } from "../canvas/placement.js"
import type { Viewport } from "./transform.js"

export type Placement = {
  record: SceneNode
  parent: string | null
  node: Occurrence
  view: Viewport
  points: readonly Point[]
  style: Appearance
  strokeWidthMm: number | undefined
}

export function project({ from, to, curve }: Line & { curve?: Arc | Bezier }, map: Affine) {
  const edge = { fromMm: apply(map, from), toMm: apply(map, to) }
  if (!curve) return edge
  if (curve.kind !== "arc") {
    const { first, last } = asCubic(from, to, curve)
    return { ...edge, bezier: { firstMm: apply(map, first), lastMm: apply(map, last) } }
  }
  const { center, u, v } = arcAxes(from, to, curve, map)
  return { ...edge, arc: { centerMm: center, uMm: u, vMm: v, large: curve.large, sweep: curve.sweep } }
}

function occurrence(placement: Placement): SnapshotNode {
  const {
    node,
    record,
    parent,
    style,
    view: { map },
    strokeWidthMm,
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
    pointsMm: placement.points.map((p) => ({ ...p })),
    bboxKind: { ...record.bboxKind },
    geometryBboxMm: record.geometryBboxMm && { ...record.geometryBboxMm },
    strokeBboxMm: record.strokeBboxMm && { ...record.strokeBboxMm },
    inkBboxMm: record.inkBboxMm && { ...record.inkBboxMm },
    ...(record.source && { source: { ...record.source } }),
    ...(node.tag === "path" && { segments: segments ?? [] }),
    ...(strokeWidthMm !== undefined && { strokeWidthMm }),
  }
  if (node.tag === "text" || node.tag === "tspan")
    result.text = node.children
      .map((child) => (child.kind === "text" || child.kind === "cdata" ? child.text : ""))
      .join("")
  for (const key of ["mask", "clip-path"]) {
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
  const servers = paintServers(tree, placements)
  const result: SceneSnapshot = {
    schemaVersion: "sumi.scene/1",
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
    nodes: placements.map(occurrence),
    ...(servers && { paintServers: servers }),
    ...(sourceSha256 !== undefined && { sourceSha256 }),
    ...(inputsSha256 !== undefined && { inputsSha256 }),
  }
  return decodeScene(result)
}
