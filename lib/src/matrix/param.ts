import * as M from "../math/index.js"
import { Paper, Margin, convertUnit, type Unit } from "../canvas/index.js"
import { decode, finite, list, name, object, type Decoded, type Guard } from "../core/codec.js"
import { place } from "../geometry/index.js"
import { customPaper } from "./schema.js"

type PaperValue = keyof typeof Paper | Readonly<Decoded<typeof customPaper>>
type Range = readonly [number, number]
export type Length = "mm" | "cm" | "in" | "pt" | "px"
type Kind = Length | "deg" | "rad" | "percent" | "int" | "num"
export type Numeric<K extends Kind = Kind> = Readonly<{
  kind: K
  default: number
  range?: Range
  step?: number
  choices?: readonly number[]
}>
type Choice<T extends string> = Readonly<{ kind: "enum"; default: T; choices: readonly T[] }>
type PaperParam = Readonly<{ kind: "paper"; default: PaperValue; choices?: readonly PaperValue[] }>
type Text = Readonly<{ kind: "text" | "font"; default: string; bounds?: Range }>
type Multiple<T extends string> = Readonly<{ kind: "choices"; choices: readonly T[]; default: readonly T[] }>
type Numbers = Readonly<{ kind: "numbers"; default: readonly number[] }>
type MarginParam = Readonly<{ kind: "margin"; default: readonly number[]; fields: readonly Numeric[] }>
type TupleKind = "point" | "vector" | "size" | "rect" | "range" | "ratio"
type Tuple<K extends TupleKind = TupleKind> = Readonly<{
  kind: K
  default: readonly number[]
  fields: readonly Numeric[]
}>
export type Param =
  | Text
  | Multiple<string>
  | Numbers
  | MarginParam
  | Tuple
  | Numeric
  | Choice<string>
  | PaperParam
  | Readonly<{ kind: "bool"; default: boolean }>
export type Schema = Readonly<Record<string, Param>>
export type Values<S extends Schema> = Readonly<{ [K in keyof S]: S[K]["default"] }>
type Input<T extends Param> = T extends PaperParam
  ? Paper
  : T extends Tuple<"point" | "vector">
    ? ReturnType<typeof place>
    : T extends Tuple<"size">
      ? readonly [number, number]
      : T extends Tuple<"rect">
        ? { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
        : T extends MarginParam
          ? Margin
          : T extends Tuple<"ratio">
            ? number
            : T["default"]
export type Inputs<S extends Schema> = Readonly<{ [K in keyof S]: Input<S[K]> }>

function preset(value: string): value is keyof typeof Paper {
  return Object.prototype.propertyIsEnumerable.call(Paper, value)
}

function serialize(sheet: Paper): PaperValue {
  if (preset(sheet.name) && Paper[sheet.name] === sheet) return sheet.name
  const value = { width: sheet.width, height: sheet.height, unit: sheet.unit, name: sheet.name }
  if (!isPaper(value, "paper")) throw new TypeError("Invalid Paper.")
  return Object.freeze(value)
}

function isPaper(value: unknown, path: string): value is PaperValue {
  return typeof value === "string" ? preset(value) : customPaper(value, path)
}

function same(a: PaperValue, b: PaperValue): boolean {
  if (typeof a === "string" || typeof b === "string") return a === b
  return a.width === b.width && a.height === b.height && a.unit === b.unit && a.name === b.name
}

function unitFamily(kind: Kind): "length" | "angle" | "scalar" {
  if (kind === "mm" || kind === "cm" || kind === "in" || kind === "pt" || kind === "px") return "length"
  if (kind === "deg" || kind === "rad") return "angle"
  return "scalar"
}

function accepts(field: Param, value: unknown, path: string): boolean {
  if (field.kind === "numbers") return list(finite)(value, path)
  if (field.kind === "margin") {
    if (!list(finite)(value, path) || value.length < 1 || value.length > 4) return false
    return value.every((n) => n >= 0)
  }
  if ("fields" in field) {
    if (!list(finite, field.fields.length)(value, path)) return false
    if (field.kind === "ratio" && (!value[1] || !Number.isFinite(Number(value[0]) / value[1]))) return false
    if ((field.kind === "size" || field.kind === "rect") && value.slice(-2).some((n) => n <= 0)) return false
    if (field.kind === "range") {
      const [start, end] = field.fields
      if (!start || !end) return false
      if (unitFamily(start.kind) !== unitFamily(end.kind)) return false
      if (
        unitFamily(start.kind) === "scalar" &&
        start.kind !== end.kind &&
        !(start.kind === "num" && end.kind === "int") &&
        !(start.kind === "int" && end.kind === "num")
      )
        return false
      const a = convert(start, Number(value[0]), "mm")
      const b = convert(end, Number(value[1]), "mm")
      if (a > b) return false
    }
    return value.every((n, i) => {
      const item = field.fields[i]
      return !item || accepts(item, n, path)
    })
  }
  switch (field.kind) {
    case "choices":
      return (
        list(name)(value, path) && new Set(value).size === value.length && value.every((v) => field.choices.includes(v))
      )
    case "font":
      return name(value, path)
    case "text": {
      if (typeof value !== "string") return false
      if (!field.bounds) return true
      const length = Array.from(new Intl.Segmenter().segment(value)).length
      return length >= field.bounds[0] && length <= field.bounds[1]
    }
    case "bool":
      return typeof value === "boolean"
    case "enum":
      return typeof value === "string" && field.choices.includes(value)
    case "paper":
      return isPaper(value, path) && (!field.choices || field.choices.some((item) => same(item, value)))
    default:
      return (
        finite(value, path) &&
        (field.kind !== "int" || Number.isSafeInteger(value)) &&
        (!field.choices || field.choices.includes(value)) &&
        (!field.range || (value >= field.range[0] && value <= field.range[1]))
      )
  }
}

function checked<T extends Param>(field: T): Readonly<T> {
  if (!accepts(field, field.default, field.kind)) throw new RangeError(`Invalid default for ${field.kind}.`)
  return Object.freeze(field)
}

export function clamp(value: number, field: Numeric): number {
  if (!Number.isFinite(value)) throw new RangeError("Invalid Handle result.")
  if (field.kind === "int" && field.range) return M.clamp(value, Math.ceil(field.range[0]), Math.floor(field.range[1]))
  return field.range ? M.clamp(value, ...field.range) : value
}

export function snap(value: number, field: Numeric): number {
  const x = clamp(value, field)
  if (field.choices) return field.choices.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a))
  const step = field.step ?? (field.kind === "int" ? 1 : undefined)
  if (!step) return x
  if (!field.range) return M.snap(x, step)
  const [lo, hi] = field.range
  const base = field.kind === "int" ? Math.ceil(lo) : lo
  const nearest = M.snap(x, step, base)
  if (nearest <= hi) return Math.max(base, nearest)
  return clamp(base + M.count(hi - base, step) * step, field)
}

export function isNumericParam(field: Param | undefined): field is Numeric {
  return typeof field?.default === "number"
}

function numeric<K extends Kind>(kind: K): (value: number, range?: Range, step?: number) => Numeric<K> {
  return (value, range, step) => {
    if (range && (range.length !== 2 || !range.every(Number.isFinite) || range[0] > range[1]))
      throw new RangeError("Invalid Param range.")
    if (step !== undefined && (!Number.isFinite(step) || step <= 0 || (kind === "int" && !Number.isSafeInteger(step))))
      throw new RangeError("Invalid Param step.")
    return checked({
      kind,
      default: value,
      ...(range && { range: Object.freeze([range[0], range[1]] as const) }),
      ...(step !== undefined && { step }),
    })
  }
}

export const param = Object.freeze({
  discrete<K extends Kind>(field: Numeric<K>, values: readonly number[]) {
    if (
      !isNumericParam(field) ||
      field.step !== undefined ||
      field.choices ||
      !list(finite)(values, "choices") ||
      new Set(values).size !== values.length ||
      values.some((n) => !accepts(field, n, field.kind))
    )
      throw new TypeError("Expected distinct values for a numeric Param without a step.")
    return checked({ ...field, choices: Object.freeze([...values]) })
  },
  mm: numeric("mm"),
  cm: numeric("cm"),
  inch: numeric("in"),
  pt: numeric("pt"),
  px: numeric("px"),
  percent: numeric("percent"),
  rad: numeric("rad"),
  deg: numeric("deg"),
  int: numeric("int"),
  num: numeric("num"),
  bool(value: boolean): Readonly<{ kind: "bool"; default: boolean }> {
    return checked({ kind: "bool", default: value })
  },
  enum<const T extends string>(value: NoInfer<T>, options: readonly T[]): Choice<T> {
    if (!list(name)(options, "enum") || new Set(options).size !== options.length)
      throw new TypeError("Expected distinct enum names.")
    return checked({ kind: "enum", default: value, choices: Object.freeze([...options]) })
  },
  paper(value: Paper, options?: readonly Paper[]): PaperParam {
    const sheets = options?.map(serialize)
    if (
      sheets &&
      (!list(isPaper)(sheets, "paper") || new Set(sheets.map((sheet) => JSON.stringify(sheet))).size !== sheets.length)
    )
      throw new TypeError("Expected distinct Paper choices.")
    return checked({ kind: "paper", default: serialize(value), ...(sheets && { choices: Object.freeze(sheets) }) })
  },
  choice,
  choices,
  text,
  font,
  point: (x: Measure, y: Measure) => tuple("point", [x, y]),
  vector: (x: Measure, y: Measure) => tuple("vector", [x, y]),
  size: (width: Measure, height = width) => tuple("size", [width, height]),
  rect: (x: Measure, y: Measure, width: Measure, height: Measure) => tuple("rect", [x, y, width, height]),
  ratio: (numerator: number, denominator: number) => tuple("ratio", [numerator, denominator]),
  range: (start: number | Numeric, end: number | Numeric) => tuple("range", [start, end]),
  margin,
  numbers,
})

export function resolveParams<S extends Schema>(schema: S, overrides?: unknown): Values<S>
export function resolveParams(schema: Schema, overrides: unknown = {}): Values<Schema> {
  const entries = Object.entries(schema)
  const fields = entries.map(([key, field]) => {
    const guard: Guard<Param["default"]> = (value, path): value is Param["default"] => accepts(field, value, path)
    return [key, guard] as const
  })
  const values = decode(object({}, Object.fromEntries(fields)), overrides, "params")
  return Object.freeze(
    Object.fromEntries(
      entries.map(([key, field]) => {
        const value = Object.hasOwn(values, key) && values[key] !== undefined ? values[key] : field.default
        return [
          key,
          Array.isArray(value)
            ? Object.freeze([...value])
            : typeof value === "object"
              ? Object.freeze({ ...value })
              : value,
        ]
      }),
    ),
  )
}

export const { mm, cm, inch, pt, px, deg, rad, int, num, percent, bool } = param
export function choice<const T extends string>(first: T, ...rest: T[]): Choice<T> {
  return param.enum(first, [first, ...rest])
}
export function choices<const T extends string>(first: T, ...rest: T[]): Multiple<T> {
  const options = choice(first, ...rest)
  return checked({ kind: "choices", default: Object.freeze([first]), choices: options.choices })
}
export function text(value: string, bounds?: Range): Text {
  if (bounds && (bounds.length !== 2 || !bounds.every(Number.isSafeInteger) || bounds[0] < 0 || bounds[0] > bounds[1]))
    throw new RangeError("Invalid text bounds.")
  return checked({ kind: "text", default: value, ...(bounds && { bounds: Object.freeze([...bounds] as const) }) })
}
export function font(value: string): Text {
  return checked({ kind: "font", default: value })
}
type Stock = keyof typeof Paper | Paper
function stock(value: Stock): Paper {
  if (typeof value !== "string") return value
  if (!preset(value)) throw new TypeError("Unknown Paper.")
  return Paper[value]
}
export function paper(first: Stock, ...rest: Stock[]): PaperParam {
  return param.paper(stock(first), rest.length ? [first, ...rest].map(stock) : undefined)
}
type Measure = number | Numeric<Length>
function tuple<K extends TupleKind>(kind: K, values: readonly (number | Numeric)[]): Tuple<K> {
  if (
    !Array.isArray(values) ||
    values.some((v) => typeof v !== "number" && (!v || !isNumericParam(v) || (kind !== "range" && !isLength(v))))
  )
    throw new TypeError("Invalid compound Param.")
  const fields = Object.freeze(values.map((v) => (typeof v === "number" ? num(v) : v)))
  return checked({ kind, fields, default: Object.freeze(fields.map((f) => f.default)) })
}
export const { point, vector, size, rect, ratio, range } = param
export function margin(...sides: Measure[]): MarginParam {
  if (!sides.length || sides.length > 4) throw new RangeError("Expected one to four sides.")
  if (sides.some((v) => typeof v !== "number" && (!v || !isNumericParam(v) || !isLength(v))))
    throw new TypeError("Invalid compound Param.")
  const fields = Object.freeze(sides.map((v) => (typeof v === "number" ? num(v) : v)))
  return checked({ kind: "margin", fields, default: Object.freeze(fields.map((f) => f.default)) })
}
export function numbers(values: readonly number[]): Numbers {
  if (!Array.isArray(values) || !values.every((v) => typeof v === "number" && Number.isFinite(v)))
    throw new TypeError("Invalid numeric list Param.")
  return checked({ kind: "numbers", default: Object.freeze([...values]) })
}
export function isLength(field: Param): field is Numeric<Length> {
  return ["mm", "cm", "in", "pt", "px"].includes(field.kind)
}
export function convert(field: Numeric, value: number, unit: Unit): number {
  if (isLength(field)) return convertUnit(value, field.kind, unit)
  if (field.kind === "rad") return M.degrees(value)
  return field.kind === "percent" ? value / 100 : value
}
export function hydrate<S extends Schema>(schema: S, values: Values<S>, unit?: Unit): Inputs<S>
export function hydrate(schema: Schema, values: Values<Schema>, unit: Unit = "mm"): Readonly<Record<string, unknown>> {
  return Object.freeze(
    Object.fromEntries(
      Object.entries(values).map(([key, value]) => {
        const field = schema[key]
        if (!field) throw new TypeError("Unknown Param.")
        if (field.kind === "paper") {
          if (typeof value === "string" && preset(value)) return [key, Paper[value]]
          if (typeof value === "object" && "width" in value) return [key, Paper(value)]
          throw new TypeError("Invalid Paper.")
        }
        if (isNumericParam(field) && typeof value === "number") return [key, convert(field, value, unit)]
        if (field.kind === "margin" && Array.isArray(value)) {
          const items = value.map((n: number, i: number) => {
            const part = field.fields[i] ?? field.fields[0]
            return part && isLength(part) ? convert(part, n, unit) : n
          })
          return [key, Margin(items)]
        }
        if ("fields" in field && Array.isArray(value)) {
          const items = value.map((n: number, i: number) => {
            const part = field.fields[i]
            return part ? convert(part, n, unit) : n
          })
          const [x = 0, y = 0, width = 0, height = 0] = items
          switch (field.kind) {
            case "point":
            case "vector":
              return [key, place({ x, y }, 0, 0)]
            case "rect":
              return [key, Object.freeze({ x, y, width, height })]
            case "ratio":
              return [key, x / y]
            default:
              return [key, Object.freeze(items)]
          }
        }
        return [key, value]
      }),
    ),
  )
}
