import { presentation, type Occurrence } from "../core/index.js"
export type Appearance = Record<string, string>
export function opaque(paint: Appearance, channel: "fill" | "stroke"): boolean | undefined {
  const color = (paint[channel] ?? "black").toLowerCase()
  if (Number(paint[channel + "-opacity"] ?? 1) < 1 || color === "transparent") return false
  if (/^#(?:[\da-f]{4}|[\da-f]{8})$/.test(color)) return color.endsWith(color.length === 5 ? "f" : "ff")
  if (color === "currentcolor" || color === "inherit") return
  if (/^(?:[a-z]+|#(?:[\da-f]{3}|[\da-f]{6})|(?:rgb|hsl)\([\d.,% +-]+\))$/.test(color)) return true
}

export function inheritance(root: Occurrence): Map<Occurrence, Appearance> {
  const inherited = new Map<Occurrence, Appearance>()
  function collect(node: Occurrence, parent: Appearance): void {
    inherited.set(node, parent)
    const colors = appearance(node, parent)
    for (const child of node.children) if (child.kind === "element") collect(child, colors)
  }
  collect(root, {})
  return inherited
}

export function appearance(node: Occurrence, parent: Appearance): Appearance {
  const {
    display: _display,
    opacity: _opacity,
    overflow: _overflow,
    mask: _mask,
    "clip-path": _clip,
    ...inherited
  } = parent
  const result: Appearance = inherited
  for (const [key, value] of Object.entries(node.attrs)) if (Object.hasOwn(presentation, key)) result[key] = value
  return Object.assign(result, node.css)
}
