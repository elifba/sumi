import { count as intervals } from "../math/index.js"
import { place, type Rect, type Line } from "../geometry/index.js"

export type Ruler = Readonly<{ margin: number; length: number; minor: readonly number[]; major: readonly number[] }>
export function Ruler(span: number, unit: number, multiple: number): Ruler {
  return ruler(span, unit, multiple, false)
}

function ruler(span: number, unit: number, multiple: number, local: boolean): Ruler {
  if (
    !Number.isFinite(span) ||
    span <= 0 ||
    !Number.isFinite(unit) ||
    unit <= 0 ||
    !Number.isSafeInteger(multiple) ||
    multiple < 1
  )
    throw new RangeError("Invalid ruler dimensions.")
  const count = intervals(span, unit * multiple)
  if (count < 1 || count * multiple > 100000) throw new RangeError("Ruler requires 1 to 100000 minor intervals.")
  const length = count * multiple * unit
  const margin = (span - length) / 2
  const minor = Array.from({ length: count * multiple + 1 }, (_, i) => (local ? 0 : margin) + i * unit)
  return Object.freeze({
    margin,
    length,
    minor: Object.freeze(minor),
    major: Object.freeze(minor.filter((_, i) => i % multiple === 0)),
  })
}

type Lines = Readonly<{ horizontal: readonly Line[]; vertical: readonly Line[] }>
export type Grid = Readonly<{
  box: Rect
  row: Rect
  rows: number
  minor: Lines
  major: Lines
  halves: Lines
  border: Lines
}>

function halves(lines: readonly Line[], dx: number, dy: number): readonly Line[] {
  return Object.freeze(
    lines.slice(1).map(({ from, to }) => Object.freeze({ from: place(from, dx, dy), to: place(to, dx, dy) })),
  )
}

function border(lines: readonly Line[]): readonly Line[] {
  return Object.freeze(lines.filter((_, i) => i === 0 || i === lines.length - 1))
}

function ticks(lines: readonly Line[], omitCenter = false): readonly Line[] {
  return omitCenter ? Object.freeze(lines.filter((_, i) => 2 * i !== lines.length - 1)) : Object.freeze([...lines])
}

export const Grid = Object.freeze(
  Object.assign((area: Rect, unit: number, multiple: number) => layout(area, unit, multiple, false).grid, {
    ticks,
    local: (area: Rect, unit: number, multiple: number) => layout(area, unit, multiple, true),
  }),
)

function layout(area: Rect, unit: number, multiple: number, local: boolean) {
  const x = ruler(area.width, unit, multiple, local),
    y = ruler(area.height, unit, multiple, local)
  const origin = local ? { x: 0, y: 0 } : area
  const left = local ? 0 : x.margin,
    top = local ? 0 : y.margin
  const offset = place(area, x.margin, y.margin)
  const box = Object.freeze({ ...(local ? origin : offset), width: x.length, height: y.length })
  const horizontal = Object.freeze(
    y.minor.map((pos) =>
      Object.freeze({
        from: place(origin, left, pos),
        to: place(origin, left + x.length, pos),
      }),
    ),
  )
  const vertical = Object.freeze(
    x.minor.map((pos) =>
      Object.freeze({
        from: place(origin, pos, top),
        to: place(origin, pos, top + y.length),
      }),
    ),
  )
  const major = (_: Line, index: number) => index % multiple === 0
  const majorLines = Object.freeze({
    horizontal: Object.freeze(horizontal.filter(major)),
    vertical: Object.freeze(vertical.filter(major)),
  })
  const half = (unit * multiple) / 2
  const grid: Grid = Object.freeze({
    box,
    row: Object.freeze({ ...box, height: unit * multiple }),
    rows: y.major.length - 1,
    minor: Object.freeze({ horizontal, vertical }),
    major: majorLines,
    get halves() {
      return Object.freeze({
        horizontal: halves(majorLines.horizontal, 0, -half),
        vertical: halves(majorLines.vertical, -half, 0),
      })
    },
    get border() {
      return Object.freeze({ horizontal: border(majorLines.horizontal), vertical: border(majorLines.vertical) })
    },
  })
  return Object.freeze({ offset, grid })
}
