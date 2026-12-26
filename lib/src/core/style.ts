import { decode, dictionary } from "./codec.js"
import { colors } from "./color.js"
import { tagName } from "./vocabulary.js"
import { resolve, type Slot } from "./slot.js"
import { decimal, list } from "./number.js"
import { authoredRoot, roots, revise, type Document, type VNode } from "./vnode.js"

const binding = Symbol("geometric")
export type Geometric = Readonly<{ [binding]: true; width: number; param?: string }>
export function geometric(width: number, param?: string): Geometric {
  if (!Number.isFinite(width) || width < 0 || (param !== undefined && (typeof param !== "string" || !param.trim())))
    throw new TypeError("Invalid geometric stroke width.")
  return Object.freeze({ [binding]: true as const, width, ...(param && { param }) })
}
export function isGeometric(value: unknown): value is Geometric {
  return typeof value === "object" && value !== null && binding in value && value[binding] === true
}

type Paint = Readonly<{
  fill: string
  stroke: string
  fillOpacity: number
  strokeOpacity: number
  strokeWidth: number
  strokeLinecap: "butt" | "round" | "square"
  strokeLinejoin: "miter" | "round" | "bevel"
  dash: "solid" | "dashed" | "dotted" | readonly number[]
  opacity: number
  visible: boolean
}>
type Layout = {
  fontFamily: string
  fontSize: number | string
  fontWeight: number | "normal" | "bold"
  letterSpacing: number | string
  textAnchor: "start" | "middle" | "end"
  overflow: "visible" | "hidden" | "scroll" | "auto"
}
export type PaintRules = Readonly<Record<string, Partial<Paint>>>
export type StyleRules = Readonly<Record<string, Partial<Paint & Layout>>>

export function withStyles(document: Document, options: { rules?: StyleRules; paint?: PaintRules } = {}): Document {
  const { rules, paint: paintRules } = options
  if (!rules && !paintRules) return document
  const nodes = "kind" in document ? [document] : document
  const root = nodes.at(-1)
  if (root?.kind !== "element" || root.tag !== "svg") throw new TypeError("Expected a Drawing root.")
  if (paintRules) decodePaintRules(paintRules)
  const children = [
    ...(rules ? [Style({ rules })] : []),
    ...root.children,
    ...(paintRules ? [Style({ rules: paintRules })] : []),
  ]
  const copy = revise(root, { children })
  roots.set(copy, authoredRoot(root))
  return "kind" in document ? copy : Object.freeze([...nodes.slice(0, -1), copy])
}
export type Rule = Readonly<{
  selector: string
  strokeWidth?: number
  dash?: readonly number[]
  declarations: Readonly<Record<string, string>>
}>
const appearance = {
  fill: "fill",
  stroke: "stroke",
  fillOpacity: "fill-opacity",
  strokeOpacity: "stroke-opacity",
  strokeWidth: "stroke-width",
  strokeLinecap: "stroke-linecap",
  strokeLinejoin: "stroke-linejoin",
  dash: "stroke-dasharray",
  opacity: "opacity",
  visible: "display",
} satisfies Record<keyof Paint, string>
const properties = {
  ...appearance,
  fontFamily: "font-family",
  fontSize: "font-size",
  fontWeight: "font-weight",
  letterSpacing: "letter-spacing",
  textAnchor: "text-anchor",
  overflow: "overflow",
} satisfies Record<keyof (Paint & Layout), string>

export const resolvedId = /^[a-zA-Z][a-zA-Z0-9-]*(?:_[a-zA-Z][a-zA-Z0-9-]*)*$/
const relativeId = /^(?:\.\/|(?:\.\.\/)+)[a-zA-Z][a-zA-Z0-9-]*$/

function paintRef(value: string, resolveId?: (id: string) => string, allowRelative = false): string | undefined {
  if (!value.startsWith("url(#") || !value.endsWith(")")) return undefined
  const raw = value.slice(5, -1)
  if (resolveId) {
    const id = resolveId(raw)
    return resolvedId.test(id) ? `url(#${id})` : undefined
  }
  if (resolvedId.test(raw) || (allowRelative && relativeId.test(raw))) return value
  return undefined
}

export function absoluteSelector(selector: string): boolean {
  return (
    tagName(selector) ||
    /^\.[A-Za-z_][\w-]*$/.test(selector) ||
    (selector.startsWith("#") && resolvedId.test(selector.slice(1)))
  )
}

function readRules(value: unknown, paintOnly: boolean): asserts value is StyleRules {
  const blocks = decode(dictionary(dictionary((v): v is unknown => v !== undefined)), value)
  for (const [selector, block] of Object.entries(blocks)) {
    if (paintOnly && selector === "*") throw new TypeError("PaintRules cannot use a universal selector.")
    if (
      selector !== "*" &&
      !absoluteSelector(selector) &&
      !/^#(?:\.\/|(?:\.\.\/)+)[a-zA-Z][a-zA-Z0-9-]*$/.test(selector)
    )
      throw new TypeError("Unsupported selector " + selector + ".")
    for (const [name, v] of Object.entries(block)) {
      if (paintOnly && !Object.hasOwn(appearance, name))
        throw new TypeError(`Invalid paint property ${name} at ${selector}.`)
      if (!Object.hasOwn(properties, name)) throw new TypeError(`Unknown style property ${name} at ${selector}.`)
      try {
        css(name, v, 100, undefined, !paintOnly)
      } catch (error) {
        throw new TypeError(`Invalid ${name} value at ${selector}.`, { cause: error })
      }
    }
  }
}

export function decodePaintRules(rules: unknown): PaintRules {
  readRules(rules, true)
  return rules
}

export function decodeRules(input: unknown): StyleRules {
  readRules(input, false)
  return input
}

/** Emit screened CSS for an imported editor group. */
export function scopedCSS(scope: string, rules: StyleRules): string {
  if (!scope.startsWith("#") || !resolvedId.test(scope.slice(1))) throw new TypeError("Expected a group ID.")
  const groups: { selectors: string[]; body: string }[] = []
  for (const [selector, block] of Object.entries(decodeRules(rules))) {
    if (selector.includes("/")) throw new TypeError("Expected an absolute selector.")
    const body = Object.entries(declarations(block, 100))
      .map(([key, v]) => key + ": " + v + ";")
      .join(" ")
    const qualified = scope + " " + selector
    const previous = groups.at(-1)
    if (previous?.body === body) previous.selectors.push(qualified)
    else groups.push({ selectors: [qualified], body })
  }
  return groups.map(({ selectors, body }) => selectors.join(", ") + " { " + body + " }").join("\n")
}

export function mergeRules(...layers: readonly StyleRules[]): StyleRules {
  const result: Record<string, StyleRules[string]> = Object.create(null)
  for (const layer of layers)
    for (const [selector, block] of Object.entries(layer)) result[selector] = { ...result[selector], ...block }
  return result
}

type Block = Paint & Layout
type Authored = Readonly<Record<string, { [K in keyof Block]?: Block[K] | Slot<K> }>>
export function Style({ rules }: { rules: Authored }): VNode {
  const blocks = Object.entries(rules).map(([selector, props]) => {
    const copy = Object.fromEntries(
      Object.entries(props)
        .filter(([, value]) => value !== undefined)
        .map(([k, v]) => [k, resolve(k, v)]),
    )
    if (Array.isArray(props.dash)) Object.assign(copy, { dash: Object.freeze([...props.dash]) })
    return [selector, Object.freeze(copy)]
  })
  return Object.freeze({ kind: "style", attrs: Object.freeze(Object.fromEntries(blocks)) })
}

export function paint(value: unknown): string {
  if (typeof value !== "string") throw new TypeError("Invalid static paint.")
  if (
    Object.hasOwn(colors, value.toLowerCase()) ||
    /^(?:none|currentcolor|inherit|initial|unset|#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8}))$/i.test(value)
  )
    return value
  const fn = /^(rgb|hsl)a?\(([^()]+)\)$/i.exec(value)
  const body = fn?.[2]?.trim()
  if (body) {
    const comma = body.includes(",")
    const [channels, alpha, extra] = body.split("/")
    const parts = comma ? body.split(",").map((s) => s.trim()) : (channels?.trim().split(/\s+/) ?? [])
    if (alpha !== undefined && !comma) parts.push(alpha.trim())
    const valid = parts.every((v) => /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)%?$/.test(v) && Number.isFinite(parseFloat(v)))
    const hsl = fn?.[1]?.toLowerCase() === "hsl"
    if (
      valid &&
      extra === undefined &&
      (parts.length === 3 || parts.length === 4) &&
      (comma || parts.length === (alpha === undefined ? 3 : 4)) &&
      (hsl
        ? !parts[0]?.endsWith("%") && parts[1]?.endsWith("%") && parts[2]?.endsWith("%")
        : !comma || parts.slice(0, 3).every((v) => v.endsWith("%") === parts[0]?.endsWith("%")))
    )
      return value
  }
  throw new TypeError("Invalid static paint.")
}

function css(
  key: string,
  value: unknown,
  precision: number,
  resolveId?: (id: string) => string,
  allowRelative = false,
): string {
  switch (key) {
    case "fontFamily":
      if (typeof value !== "string" || !value || value.trim() !== value || /[\p{Cc};{},"'\\]/u.test(value)) break
      return ["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui"].includes(value)
        ? value
        : `"${value}"`
    case "fontSize":
    case "letterSpacing": {
      if (
        typeof value !== "number" &&
        (typeof value !== "string" || !/^(?:0|-?\d+(?:\.\d+)?(?:px|pt|mm|cm|in))$/.test(value))
      )
        break
      if (key === "fontSize" && (typeof value === "number" ? value < 0 : value.startsWith("-"))) break
      const number = decimal(typeof value === "number" ? value : parseFloat(value), precision)
      return number === "0" ? number : number + (typeof value === "number" ? "px" : value.slice(-2))
    }
    case "fontWeight":
      if (value === "normal" || value === "bold") return value
      if (typeof value === "number" && value >= 1 && value <= 1000) return decimal(value, precision)
      break
    case "textAnchor":
      if (value === "start" || value === "middle" || value === "end") return value
      break
    case "overflow":
      if (value === "visible" || value === "hidden" || value === "auto" || value === "scroll") return value
      break
    case "visible":
      if (typeof value === "boolean") return value ? "inline" : "none"
      break
    case "strokeLinecap":
      if (value === "butt" || value === "round" || value === "square") return value
      break
    case "strokeLinejoin":
      if (value === "miter" || value === "round" || value === "bevel") return value
      break
    case "fill":
    case "stroke":
      if (typeof value === "string") {
        const ref = paintRef(value, resolveId, allowRelative)
        if (ref) return ref
      }
      return paint(value)
    case "dash":
      if (value === "solid") return "none"
      if (value === "dotted") return "1 2"
      if (value === "dashed") return "4 2"
      if (Array.isArray(value) && value.every((n) => Number.isFinite(n) && n >= 0) && value.some((n) => n > 0))
        return list(value, precision).text
      break
    default:
      if (typeof value === "number" && value >= 0 && (key === "strokeWidth" || value <= 1))
        return decimal(value, precision)
  }
  throw new TypeError(`Invalid ${key} value.`)
}

export function declarations(
  block: Partial<Paint & Layout>,
  precision: number,
  resolveId?: (id: string) => string,
): Record<string, string> {
  const names: Readonly<Record<string, string>> = properties
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(block)) {
    const name = names[key]
    if (!Object.hasOwn(names, key) || !name) throw new TypeError(`Unknown style property ${key}.`)
    result[name] = css(key, value, precision, resolveId)
  }
  return result
}
