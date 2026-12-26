type Role = "color" | "opacity" | "width" | "visible"
const role = Symbol("style")
export type Reference<R extends Role> = Readonly<{ [role]: R }>
export type Slot<K> = K extends "stroke" | "fill" | "color" | "stop-color"
  ? Reference<"color">
  : K extends "opacity" | "fill-opacity" | "stroke-opacity" | "stop-opacity" | "fillOpacity" | "strokeOpacity"
    ? Reference<"opacity">
    : K extends "stroke-width" | "strokeWidth"
      ? Reference<"width">
      : K extends "visible" | "display"
        ? Reference<"visible">
        : never

const values = new WeakMap<object, string | number | boolean>()
export function reference<R extends Role>(kind: R, value: string | number | boolean): Reference<R> {
  const ref = Object.freeze({
    [role]: kind,
    [Symbol.toPrimitive]() {
      throw new TypeError("Cannot use a Style reference in geometry.")
    },
  })
  values.set(ref, value)
  return ref
}
const keys = {
  color: ["stroke", "fill", "color", "stop-color"],
  opacity: ["opacity", "fill-opacity", "stroke-opacity", "stop-opacity", "fillOpacity", "strokeOpacity"],
  width: ["stroke-width", "strokeWidth"],
  visible: ["visible", "display"],
}
export function resolve(key: string, input: unknown): unknown {
  if (!input || typeof input !== "object" || !values.has(input)) return input
  const value = values.get(input)
  const ref = input as Reference<Role>
  if (!keys[ref[role]].includes(key)) throw new TypeError(`Incompatible Style reference for ${key}.`)
  return key === "display" ? (value ? "inline" : "none") : value
}
