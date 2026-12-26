import { canvasOf, hash, hashes, Scene, type HostViewport } from "./scene/index.js"
import { isParametric, type ParametricDrawing, type Selection } from "./matrix/index.js"
import { preRender, type Document, type PreRender } from "./core/index.js"
import { isSVGDocument } from "./component/index.js"
import { Canvas, convertUnit, type FitOptions } from "./canvas/index.js"
import { compose, type Affine } from "./geometry/index.js"

export * from "./core/index.js"
export * as M from "./math/index.js"
export * as G from "./geometry/index.js"
export { place, inset, anchors } from "./geometry/index.js"
export * from "./matrix/index.js"
export * from "./canvas/index.js"
export { Layer, Path, Repeat, Tile, tileIndices, Hatch, isSVGDocument } from "./component/index.js"
export * from "./scene/index.js"

export type Drawing = Document | ParametricDrawing

export function isDrawing(value: unknown): value is Drawing {
  return isSVGDocument(value) || isParametric(value)
}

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
  "numbers",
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
  "tileIndices",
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
  "param",
  "matrix",
  "axis",
  "rule",
] as const satisfies readonly (keyof typeof import("./index.js"))[])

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
  const scene = Scene(tree, canvasOf(tree.original, viewport))
  const root = scene.nodes[0]
  if (!root || root.boundsKind[basis] === "unknown") return { status: "needs-dom" }
  const bounds = basis === "ink" ? root.inkBounds : root.geometryBounds
  if (!bounds) throw new RangeError("Cannot fit empty content.")
  const scale = convertUnit(1, "mm", options.unit ?? "mm")
  const { canvas, translation } = Canvas.fit(
    {
      x: bounds.x * scale,
      y: bounds.y * scale,
      width: bounds.width * scale,
      height: bounds.height * scale,
    },
    options,
  )
  const transform = compose([scale, 0, 0, scale, translation.x, translation.y], scene.canvas.localToMm)
  return { status: "ok", canvas, transform }
}

/** Hash the same resolved inputs and entry-relative source digests as the CLI. */
export async function provenanceDigests(
  tree: PreRender,
  selection: Selection,
  options: {
    variantId?: string
    sources?: ReadonlyMap<string, string>
  } = {},
) {
  const { params, profile, style, rules } = selection
  const paths = options.sources && [...options.sources].toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  if (paths && (!paths.length || paths.some(([path, digest]) => !path || !/^[0-9a-f]{64}$/.test(digest))))
    throw new TypeError("Expected source paths and SHA-256 digests.")
  return {
    ...(paths && { sourceSha256: await hash(paths) }),
    inputsSha256: await hash([
      options.variantId ?? null,
      params,
      profile,
      rules,
      tree.precision,
      ...(Object.keys(style).length ? [style] : []),
    ]),
    ...(await hashes(tree, canvasOf(tree.original))),
  }
}
