import { clamp } from "../math/index.js"
import { colors } from "../core/color.js"
import type { Occurrence } from "../core/index.js"
import { styleProperties } from "#vocabulary"
export type ComputedPaint = Record<string, string>
function alpha(color: string): number | undefined {
  if (color === "none" || color === "transparent") return 0
  if (/^#[\da-f]{4}$/.test(color)) return parseInt(color.slice(-1), 16) / 15
  if (/^#[\da-f]{8}$/.test(color)) return parseInt(color.slice(-2), 16) / 255
  if (color === "inherit" || color === "currentcolor" || color === "initial" || color === "unset" || color === "revert")
    return
  if (Object.hasOwn(colors, color) || /^#(?:[\da-f]{3}|[\da-f]{6})$/.test(color)) return 1
  const body = /^(?:rgba?|hsla?)\(([^()]*)\)$/.exec(color)?.[1]
  if (!body) return
  const values = body.split(/[,/]/)
  const value = body.includes("/") ? values.at(-1) : values[3]
  if (value === undefined) return 1
  const n = parseFloat(value)
  if (Number.isFinite(n)) return value.trimEnd().endsWith("%") ? n / 100 : n
}

export function opacity(paint: ComputedPaint, channel: "fill" | "stroke"): number | undefined {
  const color = paint[channel] ?? (channel === "fill" ? "black" : "none")
  if (color === "none" || color === "transparent") return 0
  const raw = paint[channel === "fill" ? "fill-opacity" : "stroke-opacity"]
  const amount = raw === undefined ? 1 : Number(raw)
  if (!Number.isFinite(amount)) return
  if (amount <= 0) return 0
  const lower = color.toLowerCase()
  const value = alpha(lower === "currentcolor" ? (paint.color ?? "black").toLowerCase() : lower)
  if (value !== undefined) return clamp(value, 0, 1) * Math.min(1, amount)
}

export function inheritance(root: Occurrence): Map<Occurrence, ComputedPaint> {
  const inherited = new Map<Occurrence, ComputedPaint>()
  function collect(node: Occurrence, parent: ComputedPaint): void {
    inherited.set(node, parent)
    const next = appearance(node, parent)
    for (const child of node.children) if (child.kind === "element") collect(child, next)
  }
  collect(root, {})
  return inherited
}

export function appearance(node: Occurrence, parent: ComputedPaint): ComputedPaint {
  let result: ComputedPaint | undefined
  if (
    parent.display !== undefined ||
    parent.opacity !== undefined ||
    parent.overflow !== undefined ||
    parent.mask !== undefined ||
    parent["clip-path"] !== undefined ||
    parent["stop-color"] !== undefined ||
    parent["stop-opacity"] !== undefined
  ) {
    const {
      display: _display,
      opacity: _opacity,
      overflow: _overflow,
      mask: _mask,
      "clip-path": _clip,
      "stop-color": _stopColor,
      "stop-opacity": _stopOpacity,
      ...inherited
    } = parent
    result = inherited
  }
  for (const key in node.attrs) {
    if (!styleProperties.has(key) || key === "mask" || key === "clip-path" || !Object.hasOwn(node.attrs, key)) continue
    const value = node.attrs[key]
    if (value === undefined) continue
    result ??= { ...parent }
    result[key] = value
  }
  if (Object.keys(node.css).length) return Object.assign(result ?? { ...parent }, node.css)
  return result ?? parent
}
