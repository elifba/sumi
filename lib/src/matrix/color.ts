import { colors } from "../core/color.js"

export type Color = Readonly<{ kind: "color"; default: string }>
export function color(value: string): Color {
  if (typeof value !== "string") throw new TypeError("Expected a CSS color.")
  const key = value.toLowerCase()
  let hex = Object.hasOwn(colors, key) ? colors[key]?.slice(1) : key.replace(/^#/, "")
  if (!hex || !/^(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/.test(hex)) throw new TypeError(`Unknown color ${value}.`)
  if (hex.length <= 4) hex = Array.from(hex, (c) => c + c).join("")
  if (hex.length === 8 && hex.endsWith("ff")) hex = hex.slice(0, 6)
  return Object.freeze({ kind: "color", default: "#" + hex })
}
