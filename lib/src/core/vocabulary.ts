import type { DialectAttributes } from "./index.js"
import type { Slot } from "./slot.js"
import type { TransformList, TransformMatrix } from "./transform.js"
import type { Child } from "./vnode.js"
import type { Geometric } from "./style.js"

export const presentation = Object.freeze({
  fill: "paint",
  stroke: "paint",
  color: "paint",
  "fill-opacity": "number",
  "stroke-opacity": "number",
  "stroke-width": "length",
  "stroke-linecap": "string",
  "stroke-linejoin": "string",
  "stroke-dasharray": "list",
  "stroke-miterlimit": "number",
  "vector-effect": "string",
  opacity: "number",
  display: "string",
  visibility: "string",
  overflow: "string",
  "font-family": "string",
  "font-size": "length",
  "font-weight": "string",
  "letter-spacing": "length",
  "text-anchor": "string",
  "fill-rule": "string",
  "shape-rendering": "string",
} as const)

export const typography = new Set([
  "font-family",
  "font-size",
  "font-weight",
  "letter-spacing",
  "text-anchor",
  "direction",
  "dominant-baseline",
  "word-spacing",
  "font-stretch",
  "font-style",
  "font-variant",
  "font-variant-caps",
  "font-variant-east-asian",
  "font-variant-ligatures",
  "font-variant-numeric",
  "line-height",
  "text-align",
  "writing-mode",
  "-inkscape-font-specification",
])

export const styleProperties = new Set([
  ...Object.keys(presentation),
  ...typography,
  "mask",
  "clip-path",
  "stop-color",
  "stop-opacity",
  "stroke-miterlimit",
  "vector-effect",
])

const common = {
  mask: "string",
  "clip-path": "string",
  filter: "string",
  transform: "string",
  role: "string",
  id: "string",
  class: "class",
  "xml:space": "string",
  ...presentation,
} as const
const box = { x: "length", y: "length", width: "length", height: "length" } as const
const viewport = { ...box, viewBox: "list", preserveAspectRatio: "string" } as const
const gradient = {
  gradientUnits: "string",
  gradientTransform: "string",
  spreadMethod: "string",
  href: "string",
  "xlink:href": "string",
} as const

export const vocabulary = {
  svg: { ...viewport, xmlns: "string", "xmlns:xlink": "string" },
  g: {},
  text: {
    x: "length",
    y: "length",
    dx: "length",
    dy: "length",
    "dominant-baseline": "string",
    "font-style": "string",
    "writing-mode": "string",
  },
  textPath: { href: "string", "xlink:href": "string", startOffset: "length" },
  pattern: { ...box, patternUnits: "string", patternTransform: "string" },
  linearGradient: { x1: "length", y1: "length", x2: "length", y2: "length", ...gradient },
  radialGradient: { cx: "length", cy: "length", r: "length", fx: "length", fy: "length", fr: "length", ...gradient },
  stop: { offset: "length", "stop-color": "paint", "stop-opacity": "number" },
  tspan: {
    x: "length",
    y: "length",
    dx: "length",
    dy: "length",
    "dominant-baseline": "string",
    "font-style": "string",
    "writing-mode": "string",
  },
  defs: {},
  symbol: viewport,
  title: {},
  desc: {},
  clipPath: { clipPathUnits: "string" },
  mask: { ...box, maskUnits: "string", maskContentUnits: "string" },
  rect: { ...box, rx: "length", ry: "length" },
  circle: { cx: "length", cy: "length", r: "length" },
  ellipse: { cx: "length", cy: "length", rx: "length", ry: "length" },
  line: { x1: "length", y1: "length", x2: "length", y2: "length" },
  path: { d: "path" },
  polygon: { points: "list" },
  polyline: { points: "list" },
  use: { ...box, href: "string", "xlink:href": "string" },
} as const

export type Tag = keyof typeof vocabulary
type Conditional = string | number | false | null | undefined
type Value<K> = K extends "number"
  ? number
  : K extends "length"
    ? number | `${number}${"" | "%" | "mm" | "cm" | "in" | "pt" | "px"}`
    : K extends "class" | "list"
      ? string | readonly Conditional[]
      : string
type Attributes<T extends Tag> = typeof common &
  (typeof vocabulary)[T] &
  (T extends "svg" ? Record<`xmlns:${string}`, "string"> : unknown)
export type Props<T extends Tag> = DialectAttributes & {
  readonly [K in keyof Attributes<T>]?:
    | Value<Attributes<T>[K]>
    | (K extends "points" ? readonly Readonly<{ x: number; y: number }>[] : never)
    | Slot<K>
    | (K extends "stroke-width"
        ? Geometric
        : K extends "transform" | "patternTransform" | "gradientTransform"
          ? TransformList | TransformMatrix
          : never)
} & {
  readonly key?: string | number
  readonly doc?: string
  readonly children?: Child
}

export function tagName(name: string): name is Tag {
  return Object.hasOwn(vocabulary, name)
}

export function attribute(tag: Tag, key: string): string | undefined {
  const local: Readonly<Record<string, string>> = vocabulary[tag]
  const shared: Readonly<Record<string, string>> = common
  if (tag === "svg" && /^xmlns:(?!xml$)[a-zA-Z_][a-zA-Z0-9._-]*$/i.test(key)) return "string"
  if (Object.hasOwn(local, key)) return local[key]
  if (Object.hasOwn(shared, key)) return shared[key]
  return undefined
}
