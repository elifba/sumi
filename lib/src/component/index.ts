import type { Occurrence } from "../core/normalize.js"
import type { RenderOptions } from "../core/extension.js"
import { Canvas, Paper, convertUnit, type Unit } from "../canvas/index.js"
import { sheets } from "../canvas/sheet.js"
import type { Document, ElementNode } from "../core/vnode.js"
import { element, imported, attributeValue, makeElement } from "../core/vnode.js"
import { authoredRoot } from "../core/style.js"
import { presentation, type Props } from "../core/vocabulary.js"
import { hatch, type Line, type Point, type Rect, type Region } from "../geometry/index.js"
import { Path as GeometryPath } from "../geometry/path.js"
import { auto, layout as resolveLayout } from "./auto.js"
import { grid, spacing, type Spacing, type GridSpacing } from "./spacing.js"
export { Repeat } from "./repeat.js"

import { list } from "../core/number.js"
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

export type HostViewport = Readonly<{ width: number; height: number; unit: Unit }>

function dimension(value: unknown, axis: "width" | "height", host?: HostViewport): [number, Unit] {
  if (value === undefined) return host ? [host[axis], host.unit] : [axis === "width" ? 300 : 150, "px"]
  if (typeof value !== "string") throw new TypeError("Invalid SVG length.")
  if (value.endsWith("%")) {
    if (!host) throw new TypeError("A host viewport is required.")
    return [(parseFloat(value) / 100) * host[axis], host.unit]
  }
  const unit = value.slice(-2)
  return [parseFloat(value), unit === "mm" || unit === "cm" || unit === "in" || unit === "pt" ? unit : "px"]
}

export function canvasOf(root: ElementNode, host?: HostViewport): Canvas {
  const canvas = sheets.get(authoredRoot(root))
  if (!canvas && imported.has(root)) {
    const [width, unit] = dimension(root.attrs.width, "width", host)
    const [height, other] = dimension(root.attrs.height, "height", host)
    return Canvas({ width, height: convertUnit(height, other, unit), unit })
  }
  if (!canvas) throw new TypeError("Expected an SVG component.")
  return canvas
}

export function isDrawing(value: unknown): value is Document {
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

type PathAttrs = Omit<Props<"path">, "d">
type PathProps = PathAttrs & { line: Line; lines?: never; d?: never }
type Lines = Omit<PathAttrs, "id"> & { lines: readonly Line[]; line?: never; id?: never; d?: never }
type Contour = PathAttrs & { d: GeometryPath | readonly GeometryPath[]; line?: never; lines?: never }

function pair({ x, y }: Point) {
  return x + " " + y
}

function commands(path: GeometryPath): string {
  if (!(path instanceof GeometryPath)) throw new TypeError("Expected a geometry path.")
  const result = ["M", pair(path.node(0).point)]
  for (let i = 0; i < path.edgeCount; i++) {
    const { to, curve } = path.edge(i)
    if (!curve) {
      if (!path.closed || i + 1 !== path.edgeCount) result.push("L", pair(to))
    } else if (curve.kind === "quadratic") result.push("Q", pair(curve.control), pair(to))
    else if (curve.kind === "bezier") result.push("C", pair(curve.first), pair(curve.last), pair(to))
    else
      result.push(
        "A",
        String(curve.rx),
        String(curve.ry),
        String(curve.angle),
        curve.large ? "1" : "0",
        curve.sweep ? "1" : "0",
        pair(to),
      )
  }
  if (path.closed) result.push("Z")
  return result.join(" ")
}
export function Path(options: Lines): readonly ElementNode[]
export function Path(options: PathProps | Contour): ElementNode
export function Path(options: PathProps | Lines | Contour): ElementNode | readonly ElementNode[] {
  if ("d" in options) {
    const { d, ...attrs } = options
    if ("line" in options || "lines" in options || !d) throw new TypeError("Supply only one path input.")
    const paths = d instanceof GeometryPath ? [d] : d
    if (!Array.isArray(paths) || !paths.length) throw new TypeError("Expected one or more geometry paths.")
    return element("path", { ...attrs, d: Array.from(paths, commands).join(" ") })
  }
  if ("lines" in options) {
    const { lines, ...attrs } = options
    if (!Array.isArray(lines) || "line" in options || "id" in options)
      throw new TypeError("Expected independent lines without a shared ID.")
    return Object.freeze(lines.map((line) => Path({ ...attrs, line })))
  }
  const {
    line: { from, to },
    ...props
  } = options
  return element("path", { ...props, d: `M ${from.x} ${from.y} L ${to.x} ${to.y}` })
}

type HatchProps = Omit<Lines, "lines"> & {
  lines?: never
  angle: number
  step: number
  origin?: Point
  limit?: number
} & ({ box: Rect; region?: never } | { region: Region; box?: never })
export function Hatch({ box, region, angle, step, origin, limit, ...props }: HatchProps): readonly ElementNode[] {
  if ("lines" in props) throw new TypeError("Hatch supplies its own lines.")
  return Path({ ...props, lines: hatch(region ?? box, angle, step, origin, limit) })
}

type Placement = { row: number; col: number }
const rowIndex = Symbol("row")
const colIndex = Symbol("col")

function indices(parent: Occurrence, axis: keyof Placement): readonly number[] {
  if (axis !== "row" && axis !== "col") throw new TypeError("Expected a Tile row or column.")
  const values = new Set<number>()
  const key = axis === "row" ? rowIndex : colIndex
  for (const child of parent.children) {
    if (child.kind !== "element" || child.tag !== "use") continue
    const index: unknown = Reflect.get(child.original.attrs, key)
    if (typeof index === "number") values.add(index)
  }
  return Object.freeze([...values])
}

function placeRows<T extends { count?: number; dy: number }>(
  height: number,
  blocks: readonly T[],
  { fit = "origin" }: { fit?: "origin" | "complete" } = {},
): { block: T; y: number; ny: number }[] {
  if (!Number.isFinite(height) || height <= 0) throw new RangeError("Invalid row height limit.")
  if (fit !== "origin" && fit !== "complete") throw new TypeError("Invalid row fit.")
  let next = 0
  return blocks.map((block, index) => {
    const { count, dy } = block
    if (count === undefined && index !== blocks.length - 1) throw new RangeError("Only the last block can omit count.")
    if (!Number.isFinite(dy) || dy <= 0 || (count !== undefined && (!Number.isSafeInteger(count) || count < 1)))
      throw new RangeError("Expected a positive row count and step.")
    const y = next
    const tolerance = Math.min(dy / 2, Number.EPSILON * height * (fit === "complete" ? blocks.length + 1 : 1))
    const complete = Math.floor((height - y + tolerance) / dy)
    const capacity = Math.max(0, fit === "complete" ? complete : complete + 1)
    const ny = count === undefined ? capacity : Math.min(count, capacity)
    next += (count ?? ny) * dy
    if (!Number.isSafeInteger(ny) || !Number.isFinite(next)) throw new RangeError("Row count or position out of range.")
    return { block, y, ny }
  })
}
type PaintKeys = keyof typeof import("../core/vocabulary.js").presentation
type TileProps = (
  | { href: string; def?: never; children?: never }
  | { def: string; children: NonNullable<Props<"g">["children"]>; href?: never }
) & {
  x?: number
  y?: number
  id?: (row: number, col: number) => string
  doc?: string
} & { [K in PaintKeys]?: Props<"use">[K] | ((position: Placement) => Props<"use">[K]) }

type AxisTile = TileProps & Spacing
type GridTile = TileProps & GridSpacing
function classes(axis: string, index: number, total: number): string[] {
  const prefix = `tile-${axis}-`
  return [prefix + index, ...(index === 1 ? [prefix + "first"] : []), ...(index === total ? [prefix + "last"] : [])]
}
function tileTarget(href: string | undefined, def: string | undefined, children: TileProps["children"]) {
  if (def !== undefined ? !def || href !== undefined || children == null : children !== undefined || !href)
    throw new TypeError("Supply a definition and children or a reference.")
  return href ?? "#" + def
}
function definition(id: string, children: TileProps["children"]) {
  return element("defs", { children: element("g", { id, children }) })
}
function tile(
  { href, def, children, x = 0, y = 0, id, doc, ...paint }: TileProps,
  cols: number,
  rows: number,
  dx: number,
  dy: number,
): readonly ElementNode[] {
  const target = attributeValue("href", tileTarget(href, def, children))
  const entries = Object.entries(paint)
  for (const [key] of entries)
    if (!Object.hasOwn(presentation, key)) throw new TypeError(`Invalid Tile property ${key}.`)
  if (
    !Number.isSafeInteger(rows) ||
    !Number.isSafeInteger(cols) ||
    rows <= 0 ||
    cols <= 0 ||
    rows * cols + (def === undefined ? 0 : 1) >= 2 ** 32 ||
    !Number.isFinite(x + (cols - 1) * dx) ||
    !Number.isFinite(y + (rows - 1) * dy)
  )
    throw new RangeError("Invalid tile dimensions.")
  const columns: string[][] = []
  const uses: ElementNode[] = []
  for (let row = 1; row <= rows; row++) {
    const rowClasses = classes("row", row, rows)
    const top = row === 1 && y === 0 ? undefined : y + (row - 1) * dy
    for (let col = 1; col <= cols; col++) {
      const colClasses = (columns[col] ??= classes("col", col, cols))
      const attrs: Record<string, unknown> = { [rowIndex]: row, [colIndex]: col }
      for (const [name, value] of entries) {
        const input = attributeValue(name, typeof value === "function" ? value({ row, col }) : value)
        if (input != null) attrs[name] = input
      }
      attrs.href = target
      if (doc !== undefined) attrs.doc = doc
      const key = id && attributeValue("id", id(row, col))
      if (key != null) attrs.id = key
      attrs.class = Object.freeze([...rowClasses, ...colClasses])
      if (col !== 1 || x !== 0) attrs.x = x + (col - 1) * dx
      if (top !== undefined) attrs.y = top
      uses.push(makeElement("use", attrs))
    }
  }
  if (def !== undefined) uses.unshift(definition(def, children))
  return Object.freeze(uses)
}
function axisTile(options: AxisTile, horizontal: boolean) {
  const { n, d, span, size, gap, align, ...props } = options
  if (size === "auto") {
    const { def, href, children, ...rest } = props
    const target = tileTarget(href, def, children)
    const sample = element("use", { href: target })
    const pending = auto((measure) => {
      const extent = measure(sample, horizontal, target)
      return placeTile(
        { ...rest, href: target },
        horizontal,
        spacing({ n, d, span, size: extent.size, gap, align }),
        extent.origin,
      )
    })
    return Object.freeze(def === undefined ? [pending] : [definition(def, children), pending])
  }
  return placeTile(props, horizontal, spacing({ n, d, span, size, gap, align }), 0, size !== undefined)
}

function placeTile(
  props: TileProps,
  horizontal: boolean,
  layout: ReturnType<typeof spacing>,
  origin: number,
  sized = true,
) {
  if (!layout.n && sized) return Object.freeze([])
  if (horizontal) return tile({ ...props, x: (props.x ?? 0) + layout.offset - origin }, layout.n, 1, layout.d, 0)
  return tile({ ...props, y: (props.y ?? 0) + layout.offset - origin }, 1, layout.n, 0, layout.d)
}

export const Tile = Object.assign(
  (options: GridTile) => {
    const { nx, ny, width, height, d, ...props } = options
    const { cols, rows, dx, dy } = grid({ nx, ny, width, height, d })
    return tile(props, cols, rows, dx, dy)
  },
  {
    indices,
    rows: placeRows,
    X: (options: AxisTile) => axisTile(options, true),
    Y: (options: AxisTile) => axisTile(options, false),
  },
)
