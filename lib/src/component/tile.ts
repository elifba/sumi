import type { Occurrence } from "../core/normalize.js"
import { attributeValue, def, element, makeElement, type VNode } from "../core/vnode.js"
import { presentation, type Props } from "../core/vocabulary.js"
import { auto } from "./layout.js"
import { grid, limit, spacing, type Spacing, type GridSpacing } from "./spacing.js"

type Placement = { row: number; col: number }
const rowIndex = Symbol("row")
const colIndex = Symbol("col")

export function tileIndices(parent: Occurrence, axis: keyof Placement): readonly number[] {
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
  id?: (position: Placement) => string
  doc?: string | ((position: Placement) => string | undefined)
} & { [K in PaintKeys]?: Props<"use">[K] | ((position: Placement) => Props<"use">[K]) }

type AxisTile = TileProps & Spacing
type GridTile = TileProps & GridSpacing
function classes(axis: string, index: number, total: number): string[] {
  const prefix = `tile-${axis}-`
  return [prefix + index, ...(index === 1 ? [prefix + "first"] : []), ...(index === total ? [prefix + "last"] : [])]
}
function tileTarget(href: string | undefined, defId: string | undefined, children: TileProps["children"]) {
  if (defId !== undefined ? !defId || href !== undefined || children == null : children !== undefined || !href)
    throw new TypeError("Supply a definition and children or a reference.")
  return href ?? "#" + defId
}
function definition(id: string, children: TileProps["children"]): VNode {
  return def(element("g", { id, children }))
}
function tile(
  { href, def: defId, children, x = 0, y = 0, id, doc, ...paint }: TileProps,
  cols: number,
  rows: number,
  dx: number,
  dy: number,
): readonly VNode[] {
  const target = attributeValue("href", tileTarget(href, defId, children))
  const entries = Object.entries(paint)
  for (const [key] of entries)
    if (!Object.hasOwn(presentation, key)) throw new TypeError(`Invalid Tile property ${key}.`)
  if (
    !Number.isSafeInteger(rows) ||
    !Number.isSafeInteger(cols) ||
    rows < 0 ||
    cols < 0 ||
    !Number.isFinite(x + (cols - 1) * dx) ||
    !Number.isFinite(y + (rows - 1) * dy)
  )
    throw new RangeError("Invalid tile dimensions.")
  limit(rows * cols + (defId === undefined ? 0 : 1))
  if (!cols || !rows) return Object.freeze([])
  const columns: string[][] = []
  const uses: VNode[] = []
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
      const note = typeof doc === "function" ? doc({ row, col }) : doc
      if (note !== undefined) attrs.doc = note
      const key = id && attributeValue("id", id({ row, col }))
      if (key != null) attrs.id = key
      attrs.class = Object.freeze([...rowClasses, ...colClasses])
      if (col !== 1 || x !== 0) attrs.x = x + (col - 1) * dx
      if (top !== undefined) attrs.y = top
      uses.push(makeElement("use", attrs))
    }
  }
  if (defId !== undefined) uses.unshift(definition(defId, children))
  return Object.freeze(uses)
}
function axisTile(options: AxisTile, horizontal: boolean) {
  const { n, d, span, size, gap, align, ...props } = options
  if (size === "auto") {
    const { def: defId, href, children } = props
    const target = tileTarget(href, defId, children)
    const sample = defId === undefined ? element("use", { href: target }) : element("g", { id: defId, children })
    const pending = auto(
      (measure) => {
        const extent = measure(sample, horizontal, href)
        return placeTile(props, horizontal, spacing({ n, d, span, size: extent.size, gap, align }), extent.origin)
      },
      defId === undefined ? undefined : sample,
    )
    return Object.freeze([pending])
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

export const Tile = Object.freeze(
  Object.assign(
    (options: GridTile) => {
      const { nx, ny, width, height, d, ...props } = options
      const { cols, rows, dx, dy } = grid({ nx, ny, width, height, d })
      return tile(props, cols, rows, dx, dy)
    },
    {
      rows: placeRows,
      X: (options: AxisTile) => axisTile(options, true),
      Y: (options: AxisTile) => axisTile(options, false),
    },
  ),
)
