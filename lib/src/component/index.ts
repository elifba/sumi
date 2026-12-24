import type { RenderOptions } from "../core/extension.js"
import { Canvas, Paper } from "../canvas/index.js"
import { sheets } from "../scene/sheet.js"
import { element, imported, isPrologNode, type Document, type ElementNode } from "../core/vnode.js"
import { authoredRoot } from "../core/style.js"
import type { Props } from "../core/vocabulary.js"
import { list } from "../core/number.js"
import { layout as resolveLayout } from "./auto.js"

export { canvasOf, type HostViewport } from "../scene/sheet.js"
export { Hatch, Path } from "./path.js"
export { Repeat } from "./repeat.js"
export { Tile } from "./tile.js"

export type Dimensions = number | readonly [number, number]
type Box = string | readonly [number, number, number, number]
type Layout = Pick<Parameters<typeof Canvas>[0], "margin" | "origin" | "bleed" | "scale" | "unit">
type Sheet =
  | ({ canvas: Canvas; size?: never; paper?: never; width?: never; height?: never } & Partial<
      Record<keyof Layout, never>
    >)
  | (Layout &
      ({ canvas?: never } & (
        | { size: Dimensions; width?: never; height?: never; paper?: never }
        | { paper: Paper | keyof typeof Paper; size?: never; width?: never; height?: never }
        | { width: number; height: number; size?: never; paper?: never }
        | { viewBox: Box; size?: never; paper?: never; width?: never; height?: never }
      )))
export type SVGProps = Omit<Props<"svg">, "width" | "height" | "viewBox" | "xmlns" | "x" | "y"> &
  Sheet & { viewBox?: Box } & Pick<RenderOptions, "extensions">

export function sheet({
  canvas,
  size,
  paper,
  width,
  height,
  unit,
  origin,
  scale,
  margin,
  bleed,
  viewBox,
}: SVGProps): Canvas {
  if (
    [canvas, size, paper, width ?? height].filter((v) => v !== undefined).length > 1 ||
    (canvas && [unit, origin, scale, margin, bleed].some((v) => v !== undefined))
  )
    throw new TypeError("Conflicting sheet dimensions.")
  const box = viewBox === undefined ? undefined : list(viewBox, 16).values
  if (box && (box.length !== 4 || !(Number(box[2]) > 0 && Number(box[3]) > 0))) throw new RangeError("Invalid viewBox.")
  if (canvas) return canvas
  const preset = typeof paper === "string" ? (Object.hasOwn(Paper, paper) ? Paper[paper] : undefined) : paper
  if (paper !== undefined && (!preset || (unit !== undefined && unit !== preset.unit)))
    throw new TypeError("Invalid Paper or unit.")
  if (size !== undefined && typeof size !== "number" && (!Array.isArray(size) || size.length !== 2))
    throw new TypeError("Expected a square or a pair of dimensions.")
  const [w, h] =
    typeof size === "number"
      ? [size, size]
      : (size ?? (width !== undefined || height !== undefined ? [width, height] : [box?.[2], box?.[3]]))
  return Canvas({
    ...(preset ?? { width: w ?? 0, height: h ?? 0 }),
    ...(unit !== undefined && { unit }),
    ...(origin !== undefined && { origin }),
    ...(scale !== undefined && { scale }),
    ...(margin !== undefined && { margin }),
    ...(bleed !== undefined && { bleed }),
  })
}

export function SVG(options: SVGProps): ElementNode {
  const { extensions, viewBox, ...props } = options
  const canvas = sheet(options)
  for (const name of ["xmlns", "x", "y"])
    if (Object.hasOwn(props, name)) throw new TypeError(`Invalid root attribute ${name}.`)
  const attributes = Object.fromEntries(
    Object.entries(props).filter(
      ([key]) =>
        !["canvas", "paper", "size", "width", "height", "unit", "origin", "margin", "bleed", "scale"].includes(key),
    ),
  )
  const { x, y, width, height } = canvas.bleed
  const root = resolveLayout(
    element("svg", {
      xmlns: "http://www.w3.org/2000/svg",
      width: `${width / canvas.scale}${canvas.unit}`,
      height: `${height / canvas.scale}${canvas.unit}`,
      viewBox: viewBox ?? [x, y, width, height],
      ...attributes,
    }),
  )
  const node = extensions ? Object.freeze({ ...root, extensions: Object.freeze([...extensions]) }) : root
  sheets.set(node, canvas)
  return node
}

export function isSVGDocument(value: unknown): value is Document {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length - 1; i++) if (!isPrologNode(value[i], i)) return false
  }
  const root = Array.isArray(value) ? value.at(-1) : value
  return (
    !!root && typeof root === "object" && (sheets.has(authoredRoot(root)) || (root.tag === "svg" && imported.has(root)))
  )
}

export function Layer({
  name,
  locked,
  ...props
}: Props<"g"> & { id: string; name?: string; locked?: boolean }): ElementNode {
  const layer = Object.freeze({ ...(name && { name }), ...(locked && { locked }) })
  return Object.freeze({ ...element("g", props), layer })
}
