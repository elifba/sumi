import { place, type Point, type Rect } from "../geometry/index.js"
import { convertUnit, Paper, type Size, type Unit } from "./paper.js"

export { Grid, Ruler, type Ruler as RulerScale } from "./grid.js"
export { convertUnit, Paper, type Unit } from "./paper.js"

type Sides = number | readonly number[]
type Facing = { top: number; bottom: number; inside: number; outside: number; side: "recto" | "verso" }
type Origin = "inner" | "paper" | "center" | readonly [number, number]
export type Margin = readonly [top: number, right: number, bottom: number, left: number]

export function Margin(input: Sides | Facing): Margin {
  if (typeof input === "object" && input && "side" in input) {
    const { top, bottom, inside, outside, side } = input
    if (side !== "recto" && side !== "verso") throw new RangeError("Expected a recto or verso margin.")
    return sides(side === "recto" ? [top, outside, bottom, inside] : [top, inside, bottom, outside])
  }
  return sides(input)
}

function sides(input: Sides): Margin {
  const values = typeof input === "number" ? [input] : input
  if (
    !Array.isArray(values) ||
    !values.length ||
    values.length > 4 ||
    Array.from(values).some((n) => !Number.isFinite(n) || n < 0)
  )
    throw new RangeError("Use one to four nonnegative sides.")
  const [top, right = top, bottom = top, left = right] = values
  return Object.freeze([top, right, bottom, left] as const)
}

function rotateSides([top, right, bottom, left]: Margin): Margin {
  return [left, top, right, bottom]
}

type Sheet = Size & { scale?: number; margin?: Sides | Facing; bleed?: Sides; origin?: Origin }
export type Canvas = Readonly<{
  unit: Unit
  scale: number
  paper: Paper
  margin: Margin
  origin: Origin
  inner: Rect
  trim: Rect
  bleed: Rect
  toUnit: (value: number, from: Unit) => number
  with: (changes: Partial<Sheet>) => Canvas
  rotate: () => Canvas
  portrait: () => Canvas
  landscape: () => Canvas
}>

function box(x: number, y: number, width: number, height: number): Rect {
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
    throw new RangeError("Use finite coordinates and positive box dimensions.")
  return Object.freeze({ x, y, width, height })
}

function canvas(sheet: Sheet): Canvas {
  const paper = Paper(sheet)
  const { unit } = paper
  const { scale = 1 } = sheet
  if (!Number.isFinite(scale) || scale <= 0) throw new RangeError("Use a positive finite scale.")
  const width = paper.width * scale,
    height = paper.height * scale
  const { margin: edges = 0, bleed: extra = 0 } = sheet
  const margin = Margin(edges)
  const bleed = sides(extra)
  const [t, r, b, l] = sides(margin.map((n) => n * scale))
  const [bt, br, bb, bl] = sides(bleed.map((n) => n * scale))
  let { origin = "inner" } = sheet
  if (typeof origin === "string") {
    if (!["inner", "paper", "center"].includes(origin)) throw new RangeError("Invalid trim origin.")
  } else {
    if (!Array.isArray(origin) || origin.length !== 2) throw new RangeError("Invalid trim origin.")
    origin = Object.freeze([origin[0], origin[1]] as const)
  }
  const [x, y] =
    origin === "center"
      ? [-width / 2, -height / 2]
      : origin === "inner"
        ? [-l, -t]
        : origin === "paper"
          ? [0, 0]
          : origin
  const rotate = () =>
    canvas({
      ...paper.rotate(),
      scale,
      margin: rotateSides(margin),
      bleed: rotateSides(bleed),
      origin: typeof origin === "string" ? origin : [-y - height, x],
    })
  const result: Canvas = Object.freeze({
    unit,
    scale,
    paper,
    margin,
    origin,
    rotate,
    trim: box(x, y, width, height),
    inner: box(x + l, y + t, width - l - r, height - t - b),
    bleed: box(x - bl, y - bt, width + bl + br, height + bt + bb),
    toUnit: (value: number, from: Unit) => convertUnit(value * scale, from, unit),
    with: (changes: Partial<Sheet>) => canvas({ ...paper, scale, margin, bleed, origin, ...changes }),
    portrait: () => (width > height ? rotate() : result),
    landscape: () => (height > width ? rotate() : result),
  })
  return result
}

export type Fit = Readonly<{ canvas: Canvas; translation: Point }>
export type FitOptions = { padding?: Sides; unit?: Unit; origin?: Origin }

function fit(bounds: Rect, { padding = 0, unit = "mm", origin = "inner" }: FitOptions = {}): Fit {
  const { x, y, width, height } = box(bounds.x, bounds.y, bounds.width, bounds.height)
  const margin = sides(padding)
  const [top, right, bottom, left] = margin
  const sheet = canvas({ width: width + left + right, height: height + top + bottom, margin, origin, unit })
  return Object.freeze({ canvas: sheet, translation: place(sheet.inner, -x, -y) })
}

export const Canvas = Object.freeze(Object.assign(canvas, { fit } as const))
