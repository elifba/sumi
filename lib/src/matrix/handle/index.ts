import { decode, finite, flag, list, name, object, oneOf, text } from "../../core/codec.js"
import type { Document, HandleData, VNode } from "../../core/vnode.js"
import { isPlaced, type Point } from "../../geometry/point.js"
import { isNumericParam, type Schema, type Values } from "../param.js"

type NumericParamKey<P> = {
  [K in keyof P]-?: P[K] extends number ? (number extends P[K] ? K : never) : never
}[keyof P] &
  string

type Vary<K extends string> = {
  [A in K]: readonly [A] | readonly [A, Exclude<K, A>]
}[K]

export type DragEvent<P> = Readonly<{
  pointer: Point
  start: Readonly<{ pointer: Point; params: Readonly<P> }>
  delta: Point
}>

export type HandleProps<P> = Omit<HandleData, "vary"> &
  ({ vary: Vary<NumericParamKey<P>>; solve?: never } | { solve: (drag: DragEvent<P>) => Partial<P>; vary?: never })

export type RenderContext<S extends Schema> = Readonly<{ Handle: (props: HandleProps<Values<S>>) => VNode }>
const coordinates = object({ x: finite, y: finite })
export function point(value: unknown, path: string): value is Point {
  return isPlaced(value) || coordinates(value, path)
}
const quadratic = object({ kind: oneOf("quadratic"), control: point })
const cubic = object({ kind: oneOf("cubic"), first: point, last: point })
const arc = object({ kind: oneOf("arc"), rx: finite, ry: finite, angle: finite, large: flag, sweep: flag })

function position(value: Point): Point {
  return Object.freeze({ ...decode(point, value) })
}

function guideOf({ from, to, curve }: NonNullable<HandleData["guide"]>) {
  const edge = { from: position(from), to: position(to) }
  if (curve === undefined) return Object.freeze(edge)
  if (curve.kind === "quadratic") {
    const { control } = decode(quadratic, curve)
    return Object.freeze({ ...edge, curve: Object.freeze({ kind: "quadratic" as const, control: position(control) }) })
  }
  if (curve.kind === "cubic") {
    const { first, last } = decode(cubic, curve)
    return Object.freeze({
      ...edge,
      curve: Object.freeze({ kind: "cubic" as const, first: position(first), last: position(last) }),
    })
  }
  const value = decode(arc, curve)
  if (value.rx <= 0 || value.ry <= 0 || (from.x === to.x && from.y === to.y))
    throw new RangeError("Invalid Handle arc.")
  return Object.freeze({ ...edge, curve: Object.freeze({ ...value }) })
}

type Trial = (patch: Readonly<Record<string, number>>) => Document
type Binding = { vary: readonly string[]; trial: Trial } | { solve: (pointer: Point, start: Point) => unknown }
export const bindings = new WeakMap<HandleData, Binding>()

export function context<S extends Schema>(schema: S, params: Values<S>, trial: Trial): RenderContext<S> {
  function Handle({ id, at, label, guide, vary, solve }: HandleProps<Values<S>>): VNode {
    if (!name(id, "id") || (label !== undefined && !text(label, "label"))) throw new TypeError("Invalid Handle.")
    if (vary !== undefined) {
      const keys = decode(list(name), vary)
      if (
        solve !== undefined ||
        !keys.length ||
        keys.length > 2 ||
        new Set(keys).size !== keys.length ||
        keys.some((key) => !Object.hasOwn(schema, key) || !isNumericParam(schema[key]))
      )
        throw new TypeError("Handle vary requires one or two distinct numeric Params.")
    } else if (typeof solve !== "function") throw new TypeError("Expected Handle vary or solve.")
    const data = Object.freeze({
      id,
      at: position(at),
      ...(label !== undefined && { label }),
      ...(guide !== undefined && { guide: guideOf(guide) }),
      ...(vary !== undefined && { vary: Object.freeze([...vary]) }),
    })
    if (solve) {
      bindings.set(data, {
        solve(pointer, start) {
          const delta = position({ x: pointer.x - start.x, y: pointer.y - start.y })
          return solve(
            Object.freeze({
              pointer: position(pointer),
              start: Object.freeze({ pointer: position(start), params }),
              delta,
            }),
          )
        },
      })
    } else bindings.set(data, { vary: Object.freeze([...vary]), trial })
    return Object.freeze({ kind: "handle", data })
  }
  return Object.freeze({ Handle })
}
