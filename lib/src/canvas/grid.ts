import { place, type Rect, type Line } from "../geometry/index.js"

type Scale = Readonly<{ margin: number; length: number; minor: readonly number[]; major: readonly number[] }>
export function Ruler(span: number, unit: number, multiple: number): Scale {
  if (
    !Number.isFinite(span) ||
    span <= 0 ||
    !Number.isFinite(unit) ||
    unit <= 0 ||
    !Number.isSafeInteger(multiple) ||
    multiple < 1
  )
    throw new RangeError("Invalid ruler dimensions.")
  const ratio = span / (unit * multiple)
  const count = Math.floor(ratio + Number.EPSILON * ratio)
  if (count < 1 || count * multiple > 100000) throw new RangeError("Ruler requires 1 to 100000 minor intervals.")
  const length = count * multiple * unit
  const margin = (span - length) / 2
  const minor = Array.from({ length: count * multiple + 1 }, (_, i) => margin + i * unit)
  return Object.freeze({
    margin,
    length,
    minor: Object.freeze(minor),
    major: Object.freeze(minor.filter((_, i) => i % multiple === 0)),
  })
}

type Lines = Readonly<{ horizontal: readonly Line[]; vertical: readonly Line[] }>
export type Grid = Readonly<{ box: Rect; row: Rect; rows: number; minor: Lines; major: Lines }>

export function Grid(area: Rect, unit: number, multiple: number): Grid {
  const x = Ruler(area.width, unit, multiple),
    y = Ruler(area.height, unit, multiple)
  const box = Object.freeze({ ...place(area, x.margin, y.margin), width: x.length, height: y.length })
  const horizontal = y.minor.map((offset) =>
    Object.freeze({
      from: place(area, x.margin, offset),
      to: place(area, x.margin + x.length, offset),
    }),
  )
  const vertical = x.minor.map((offset) =>
    Object.freeze({
      from: place(area, offset, y.margin),
      to: place(area, offset, y.margin + y.length),
    }),
  )
  const major = (_: Line, index: number) => index % multiple === 0
  return {
    box,
    row: { ...box, height: unit * multiple },
    rows: y.major.length - 1,
    minor: { horizontal, vertical },
    major: { horizontal: horizontal.filter(major), vertical: vertical.filter(major) },
  }
}
