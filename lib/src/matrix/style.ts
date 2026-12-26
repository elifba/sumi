import { decode, object, type Guard } from "../core/codec.js"
import { colors } from "../core/color.js"
import { paint as validatePaint } from "../core/style.js"
import { reference, type Reference } from "../core/slot.js"
import type { Unit } from "../canvas/index.js"
import { convert, isLength, resolveParams, type Numeric, type Length } from "./param.js"

export type Color = Readonly<{ kind: "color"; default: string }>
export function color(value: string): Color {
  if (typeof value !== "string") throw new TypeError("Expected a CSS color.")
  const lower = value.toLowerCase()
  if (lower === "none") return Object.freeze({ kind: "color", default: "none" })
  if (lower === "currentcolor") return Object.freeze({ kind: "color", default: "currentColor" })
  if (lower === "transparent") return Object.freeze({ kind: "color", default: "transparent" })
  const hex = Object.hasOwn(colors, lower) ? colors[lower]?.slice(1) : lower.startsWith("#") ? lower.slice(1) : ""
  if (hex && /^(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/.test(hex)) {
    let full = hex.length <= 4 ? Array.from(hex, (c) => c + c).join("") : hex
    if (full.length === 8 && full.endsWith("ff")) full = full.slice(0, 6)
    return Object.freeze({ kind: "color", default: "#" + full })
  }
  if (/^(?:rgb|hsl)a?\(/i.test(value)) {
    validatePaint(value)
    return Object.freeze({ kind: "color", default: value })
  }
  throw new TypeError(`Unknown color ${value}.`)
}

type Field = Color | Numeric<Length | "percent" | "num"> | Readonly<{ kind: "bool"; default: boolean }>
export type StyleSchema = Readonly<Record<string, Field>>
export type StyleValues<A extends StyleSchema = StyleSchema> = string extends keyof A
  ? Readonly<Record<string, number | string | boolean>>
  : { readonly [K in keyof A]?: A[K]["default"] }
export type StyleRefs<A extends StyleSchema> = {
  readonly [K in keyof A]: Reference<
    A[K] extends Color
      ? "color"
      : A[K] extends { kind: "bool" }
        ? "visible"
        : A[K] extends Numeric<Length>
          ? "width"
          : "opacity"
  >
}

const check: Guard<string | number | boolean> = (v): v is string | number | boolean =>
  typeof v === "string" || typeof v === "number" || typeof v === "boolean"

export function resolveStyle(fields: StyleSchema, input: unknown): StyleValues {
  const values = decode(object({}, Object.fromEntries(Object.keys(fields).map((k) => [k, check]))), input, "style")
  return Object.freeze(
    Object.fromEntries(
      Object.entries(values).map(([key, value]) => {
        const field = fields[key]
        if (
          !field ||
          !["color", "bool", "mm", "cm", "in", "pt", "px", "num", "percent"].includes(field.kind) ||
          value === undefined
        )
          throw new TypeError("Invalid Style edit.")
        if (field.kind === "color") {
          if (typeof value !== "string") throw new TypeError("Expected a color.")
          return [key, color(value).default]
        }
        resolveParams({ value: field }, { value })
        if (
          typeof value === "number" &&
          (value < 0 || (!isLength(field) && value > (field.kind === "percent" ? 100 : 1)))
        )
          throw new RangeError("Invalid Style value.")
        return [key, value]
      }),
    ),
  )
}

export function references<A extends StyleSchema>(fields: A, values: StyleValues, unit: Unit): StyleRefs<A>
export function references(fields: StyleSchema, values: StyleValues, unit: Unit): Readonly<Record<string, object>> {
  return Object.freeze(
    Object.fromEntries(
      Object.entries(fields).map(([key, field]) => {
        const value = values[key] ?? field.default
        if (field.kind === "color") return [key, reference("color", value)]
        if (field.kind === "bool") return [key, reference("visible", value)]
        if (typeof value !== "number") throw new TypeError("Expected a numeric Style value.")
        return [key, reference(isLength(field) ? "width" : "opacity", convert(field, value, unit))]
      }),
    ),
  )
}
