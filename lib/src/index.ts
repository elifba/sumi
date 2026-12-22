import { hash, hashes, Scene as measure } from "./scene/index.js"
import type { Selection } from "./matrix/index.js"
import { preRender, type Document, type PreRender } from "./core/index.js"
import { canvasOf, type HostViewport } from "./component/index.js"
import { Canvas, convertUnit, type FitOptions } from "./canvas/index.js"
import { compose, type Affine } from "./geometry/index.js"

export * from "./core/index.js"
export * from "./geometry/index.js"
export * as M from "./math/index.js"
export * as G from "./geometry/index.js"
export * from "./matrix/index.js"
export * from "./canvas/index.js"
export { Layer, Path, Repeat, Tile, Hatch, canvasOf, isDrawing, type HostViewport } from "./component/index.js"
export { SVG } from "./svg.js"
import { vector as polar, type Vec, type Segment } from "./geometry/index.js"
import { displacement } from "./matrix/param.js"
type Measure = Parameters<typeof displacement>[0]
export function vector(segment: Segment): Vec
export function vector(dx: Measure, dy: Measure): ReturnType<typeof displacement>
export function vector(x: Segment | Measure, y?: Measure) {
  if (typeof x === "object" && "angle" in x) return polar(x)
  if (y === undefined) throw new TypeError("Expected two vector components.")
  return displacement(x, y)
}
export * from "./scene/index.js"

export const prelude = Object.freeze([
  "color",
  "vector",
  "mm",
  "cm",
  "inch",
  "pt",
  "px",
  "deg",
  "rad",
  "int",
  "num",
  "percent",
  "bool",
  "choice",
  "choices",
  "paper",
  "text",
  "font",
  "point",
  "size",
  "rect",
  "ratio",
  "range",
  "margin",
  "list",
  "Canvas",
  "Grid",
  "G",
  "M",
  "Scene",
  "Margin",
  "Paper",
  "Ruler",
  "Hatch",
  "Layer",
  "Path",
  "Repeat",
  "SVG",
  "Tile",
  "CDATA",
  "Style",
  "XMLDecl",
  "def",
  "geometric",
  "inset",
  "anchors",
  "Translate",
  "Rotate",
  "Scale",
  "Flip",
  "Skew",
  "Align",
  "place",
  "drawing",
  "param",
  "matrix",
  "axis",
  "rule",
] as const satisfies readonly (keyof typeof import("./index.js"))[])

export type Scene = ReturnType<typeof measure>
export function Scene(input: Document | PreRender, canvas?: Canvas): Scene {
  const tree = "root" in input ? input : preRender(input)
  return measure(tree, canvas ?? canvasOf(tree.original))
}

type FitResult = { status: "ok"; canvas: Canvas; transform: Affine } | { status: "needs-dom" }

export function fitCanvas(
  input: Document | PreRender,
  {
    basis = "geometry",
    viewport,
    ...options
  }: FitOptions & { basis?: "geometry" | "ink"; viewport?: HostViewport } = {},
): FitResult {
  const tree = "root" in input ? input : preRender(input)
  const { width, height } = tree.root.attrs
  if (!viewport && (width?.endsWith("%") || height?.endsWith("%"))) return { status: "needs-dom" }
  const scene = measure(tree, canvasOf(tree.original, viewport))
  const root = scene.nodes[0]
  if (!root || root.bboxKind[basis] === "unknown") return { status: "needs-dom" }
  const bounds = basis === "ink" ? root.inkBboxMm : root.geometryBboxMm
  if (!bounds) throw new RangeError("Cannot fit empty content.")
  const scale = convertUnit(1, "mm", options.unit ?? "mm")
  const { canvas, translation } = Canvas.fit(
    {
      x: bounds.x * scale,
      y: bounds.y * scale,
      width: bounds.w * scale,
      height: bounds.h * scale,
    },
    options,
  )
  const transform = compose([scale, 0, 0, scale, translation.x, translation.y], scene.canvas.localToMm)
  return { status: "ok", canvas, transform }
}

/** Hash the same resolved inputs and entry-relative source digests as the CLI. */
export async function evidence(
  tree: PreRender,
  selection: Selection,
  options: {
    variantId?: string
    sources?: ReadonlyMap<string, string>
  } = {},
) {
  const { params, profile, style, named } = selection
  const paths = options.sources && [...options.sources].toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  if (paths && (!paths.length || paths.some(([path, digest]) => !path || !/^[0-9a-f]{64}$/.test(digest))))
    throw new TypeError("Expected source paths and SHA-256 digests.")
  return {
    ...(paths && { sourceSha256: await hash(paths) }),
    inputsSha256: await hash([
      options.variantId ?? null,
      params,
      profile,
      style,
      tree.precision,
      ...(named && Object.keys(named).length ? [named] : []),
    ]),
    ...(await hashes(tree, canvasOf(tree.original))),
  }
}
