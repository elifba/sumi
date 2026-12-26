import { clamp } from "../math/index.js"
import { colors } from "../core/color.js"
import type { Occurrence, PreRender } from "../core/index.js"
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

export type PaintCoverage =
  | Readonly<{ kind: "empty" }>
  | Readonly<{ kind: "full"; opaque: boolean }>
  | Readonly<{ kind: "uncertain" }>

const nonPatternContent = new Set(["title", "desc", "metadata", "defs", "style"])

function hasPatternContent(server: Occurrence, tree: PreRender, visited: Set<Occurrence>): boolean {
  let current: Occurrence | undefined = server
  while (current && !visited.has(current)) {
    visited.add(current)
    if (current.children.some((child) => child.kind === "element" && !nonPatternContent.has(child.tag))) return true
    const href: string | undefined = current.attrs.href ?? current.attrs["xlink:href"]
    const next: Occurrence | undefined = href?.startsWith("#") ? tree.ids.get(href.slice(1)) : undefined
    current = next?.tag === "pattern" ? next : undefined
  }
  return false
}

function patternDimension(server: Occurrence, key: "width" | "height", tree: PreRender): string | undefined {
  const visited = new Set<Occurrence>()
  let current: Occurrence | undefined = server
  while (current && !visited.has(current)) {
    visited.add(current)
    if (current.attrs[key] !== undefined) return current.attrs[key]
    const href: string | undefined = current.attrs.href ?? current.attrs["xlink:href"]
    const next: Occurrence | undefined = href?.startsWith("#") ? tree.ids.get(href.slice(1)) : undefined
    current = next?.tag === "pattern" ? next : undefined
  }
  return undefined
}

export function coverage(
  paint: ComputedPaint,
  channel: "fill" | "stroke",
  tree: PreRender,
  getInherited: () => Map<Occurrence, ComputedPaint>,
): PaintCoverage {
  const value = opacity(paint, channel)
  if (value === 0) return { kind: "empty" }
  if (value !== undefined) return { kind: "full", opaque: value === 1 }
  const rawChan = paint[channel === "fill" ? "fill-opacity" : "stroke-opacity"]
  const chan = rawChan === undefined ? 1 : Number(rawChan)
  if (!Number.isFinite(chan)) return { kind: "uncertain" }
  if (chan <= 0) return { kind: "empty" }
  const raw = paint[channel] ?? (channel === "fill" ? "black" : "none")
  if (!raw.startsWith("url(#") || !raw.endsWith(")")) return { kind: "uncertain" }
  const server = tree.ids.get(raw.slice(5, -1))
  if (!server) return { kind: "uncertain" }
  if (server.tag === "linearGradient" || server.tag === "radialGradient") {
    const visited = new Set<Occurrence>()
    let current: Occurrence | undefined = server
    let stops: Occurrence[] = []
    let owner: Occurrence | undefined
    while (current && !visited.has(current)) {
      visited.add(current)
      const found = current.children.filter(
        (child): child is Occurrence => child.kind === "element" && child.tag === "stop",
      )
      if (found.length) {
        stops = found
        owner = current
        break
      }
      const href: string | undefined = current.attrs.href ?? current.attrs["xlink:href"]
      const next: Occurrence | undefined = href?.startsWith("#") ? tree.ids.get(href.slice(1)) : undefined
      current = next && (next.tag === "linearGradient" || next.tag === "radialGradient") ? next : undefined
    }
    if (!owner || !stops.length) return { kind: "empty" }
    const inherited = getInherited()
    const gradPaint = appearance(owner, inherited.get(owner) ?? {})
    const alphas: (number | undefined)[] = stops.map((stop) => {
      const stopPaint = appearance(stop, gradPaint)
      const rawColor = (stopPaint["stop-color"] ?? "black").toLowerCase()
      const colorAlpha = alpha(rawColor === "currentcolor" ? (stopPaint.color ?? "black").toLowerCase() : rawColor)
      const rawOp = stopPaint["stop-opacity"]
      const stopOp = rawOp === undefined ? 1 : Number(rawOp)
      if (!Number.isFinite(stopOp)) return undefined
      if (stopOp <= 0) return 0
      if (colorAlpha === undefined) return undefined
      return clamp(colorAlpha, 0, 1) * Math.min(1, stopOp) * Math.min(1, chan)
    })
    if (alphas.every((a) => a === 0)) return { kind: "empty" }
    if (alphas.every((a): a is number => a !== undefined && a > 0))
      return { kind: "full", opaque: alphas.every((a) => a === 1) }
    return { kind: "uncertain" }
  }
  if (server.tag === "pattern") {
    const w = patternDimension(server, "width", tree)
    const h = patternDimension(server, "height", tree)
    if ((w !== undefined && parseFloat(w) <= 0) || (h !== undefined && parseFloat(h) <= 0)) return { kind: "empty" }
    if (!hasPatternContent(server, tree, new Set())) return { kind: "empty" }
    return { kind: "uncertain" }
  }
  return { kind: "uncertain" }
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
