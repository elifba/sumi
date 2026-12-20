import { decode, object, type Guard } from "../core/codec.js"
import { reference, type Reference } from "../core/reference.js"
import type { Unit } from "../canvas/index.js"
import { convert, isLength, parameters, type Numeric, type Length } from "./param.js"
import { color, type Color } from "./color.js"

type Field = Color | Numeric<Length | "percent" | "num"> | Readonly<{ kind: "bool"; default: boolean }>
export type Appearance = Readonly<Record<string, Field>>
export type Edits<A extends Appearance = Appearance> = string extends keyof A
  ? Readonly<Record<string, number | string | boolean>>
  : { readonly [K in keyof A]?: A[K]["default"] }
export type References<A extends Appearance> = {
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
export function edits(fields: Appearance, input: unknown): Edits {
  const values = decode(object({}, Object.fromEntries(Object.keys(fields).map((k) => [k, check]))), input, "style")
  return Object.freeze(
    Object.fromEntries(
      Object.entries(values).map(([key, value]) => {
        const field = fields[key]
        if (
          !field ||
          !["color", "bool", "mm", "cm", "inch", "pt", "px", "num", "percent"].includes(field.kind) ||
          value === undefined
        )
          throw new TypeError("Invalid Style edit.")
        if (field.kind === "color") {
          if (typeof value !== "string") throw new TypeError("Expected a color.")
          return [key, color(value).default]
        }
        parameters({ value: field }, { value })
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
export function references<A extends Appearance>(fields: A, values: Edits, unit: Unit): References<A>
export function references(fields: Appearance, values: Edits, unit: Unit): Readonly<Record<string, object>> {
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
