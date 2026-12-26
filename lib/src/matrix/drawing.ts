import { SVG as rootElement, root as drawRoot, sheet, type SVGProps, type Dimensions } from "../component/svg.js"
import {
  Fragment,
  decodePaintRules,
  geometric,
  withStyles,
  type Child,
  type Document,
  type ElementNode,
  type PaintRules,
  type StyleRules,
} from "../core/index.js"
import { isPrologNode } from "../core/vnode.js"
import type { Canvas, Unit } from "../canvas/index.js"
import { resolveStyle, references, type StyleSchema, type StyleRefs, type StyleValues } from "./style.js"
import {
  hydrate,
  isLength,
  resolveParams,
  type Inputs,
  type Schema,
  type Values,
  type Length,
  type Numeric,
} from "./param.js"
import { context, type RenderContext } from "./handle/index.js"
import type { SceneCheck } from "./check.js"
import { name } from "../core/codec.js"

export type Exclusion = boolean | string | undefined

export function exclusionReason(result: unknown, fallback: string): string | undefined {
  if (result === false || result === undefined) return undefined
  if (result === true) return fallback
  if (typeof result === "string") {
    const reason = result.trim()
    if (!reason) throw new TypeError("Exclusion reason cannot be empty.")
    return reason
  }
  throw new TypeError("Expected a boolean or string from exclude.")
}

type Settings<A extends StyleSchema> = { profile?: string; style?: StyleValues<A> }
export type ParametricDrawing<S extends Schema = Schema, A extends StyleSchema = StyleSchema> = ((
  params?: Partial<Values<S>>,
  options?: Settings<A>,
) => Document) &
  Readonly<{
    style: A
    params: S
    exclude?(values: Values<S>): Exclusion
    checks: readonly SceneCheck<Values<S>>[]
    profiles: Readonly<Record<string, PaintRules | StyleValues<A>>>
  }>

const definitions = new WeakSet<object>()
export function isParametric(value: unknown): value is ParametricDrawing {
  return typeof value === "function" && definitions.has(value)
}

export function withOverrides(document: Document, rules: PaintRules): Document {
  const sorted = Object.entries(rules).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return sorted.length ? withStyles(document, { paint: Object.fromEntries(sorted) }) : document
}

type DynamicSheet<S extends Schema> = {
  [K in keyof SVGProps]?: SVGProps[K] | ((p: Inputs<S>) => SVGProps[K])
}
type Options<S extends Schema, A extends StyleSchema> = (
  | (SVGProps & { prolog?: Document })
  | (Omit<DynamicSheet<NoInfer<S>>, "children"> & { prolog?: Document | ((p: Inputs<NoInfer<S>>) => Document) })
) & {
  params: S
  style?: A
  rules?: StyleRules
  profiles?: Readonly<Record<string, StyleValues<NoInfer<A>> | PaintRules>>
  exclude?: (values: Values<NoInfer<S>>) => Exclusion
  checks?: readonly SceneCheck<Values<NoInfer<S>>>[]
  children?: never
}
type Static = SVGProps & { prolog?: Document }
type Stroke<S extends Schema> = {
  readonly [K in keyof S as S[K] extends Numeric<Length> ? K : never]: ReturnType<typeof geometric>
}
type Tools<S extends Schema> = RenderContext<S> & { canvas: Canvas; stroke: Stroke<S> }
type Body<S extends Schema, A extends StyleSchema> = (p: Inputs<S>, s: StyleRefs<A>, tools: Tools<S>) => Child

function strokes<S extends Schema>(schema: S, values: Inputs<S>): Stroke<S>
function strokes(schema: Schema, values: Inputs<Schema>): Readonly<Record<string, ReturnType<typeof geometric>>> {
  const result = Object.create(null)
  for (const [key, field] of Object.entries(schema))
    if (isLength(field)) {
      Object.defineProperty(result, key, { enumerable: true, get: () => geometric(Number(values[key]), key) })
    }
  return Object.freeze(result)
}

function withProlog(prolog: Document | undefined, node: ElementNode): Document {
  if (prolog === undefined) return node
  const nodes = Fragment({ children: prolog })
  if (!nodes.every(isPrologNode)) throw new TypeError("Invalid SVG prolog.")
  return Object.freeze([...nodes, node])
}

function resolveSheet<S extends Schema>(
  raw: Record<string, unknown>,
  p: Inputs<S>,
): {
  props: SVGProps
  prolog: Document | undefined
} {
  const out: Record<string, unknown> = {}
  let prolog: Document | undefined
  for (const [key, value] of Object.entries(raw)) {
    const resolved = typeof value === "function" ? (value as (p: Inputs<S>) => unknown)(p) : value
    if (key === "prolog") prolog = resolved as Document | undefined
    else if (resolved !== undefined) out[key] = resolved
  }
  return { props: out as SVGProps, prolog }
}

const sheetKeys = new Set([
  "canvas",
  "size",
  "paper",
  "width",
  "height",
  "unit",
  "origin",
  "scale",
  "margin",
  "bleed",
  "viewBox",
  "extensions",
  "prolog",
])

function isDynamic(raw: Record<string, unknown>): boolean {
  return Object.entries(raw).some(([key, value]) => sheetKeys.has(key) && typeof value === "function")
}

function isPaintRules(value: unknown): value is PaintRules {
  if (!value || typeof value !== "object") return false
  return Object.values(value).some((entry) => entry !== null && typeof entry === "object" && !Array.isArray(entry))
}

export function define<S extends Schema, A extends StyleSchema>(
  params: S,
  appearance: A,
  checks: readonly SceneCheck<Values<S>>[],
  profiles: Readonly<Record<string, PaintRules | StyleValues<A>>>,
  defaultUnit: Unit | ((values: Values<S>) => Unit),
  body: (p: Inputs<S>, s: StyleRefs<A>, tools: RenderContext<S>, profile?: string) => Document,
  exclude?: (values: Values<S>) => Exclusion,
): ParametricDrawing<S, A> {
  const ids = new Set<string>()
  const local = checks.map((check) => {
    if (
      check.scope !== "scene" ||
      !name(check.id, "id") ||
      !name(check.title, "title") ||
      typeof check.run !== "function" ||
      ids.has(check.id)
    )
      throw new TypeError("Expected distinct scene Checks.")
    ids.add(check.id)
    return Object.freeze({ ...check })
  })
  const fields = Object.freeze({ ...params })
  const style = Object.freeze({ ...appearance })
  const presets = Object.freeze({ ...profiles })
  function draw(overrides: Partial<Values<S>> = {}, options: Settings<A> = {}): Document {
    const { profile } = options
    if (profile !== undefined && !Object.hasOwn(presets, profile)) throw new TypeError(`Unknown Profile ${profile}.`)
    const values = resolveParams(fields, overrides)
    const reason = exclusionReason(exclude?.(values), "Excluded Drawing inputs.")
    if (reason !== undefined) throw new TypeError(reason)
    const unit = typeof defaultUnit === "function" ? defaultUnit(values) : defaultUnit
    const preset = profile !== undefined ? presets[profile] : undefined
    const selected = preset && !isPaintRules(preset) && Object.keys(style).length ? (preset as StyleValues<A>) : {}
    const refs = references(style, resolveStyle(style, { ...selected, ...options.style }), unit)
    const tools = context<S>(fields, values, (patch) => build(Object.freeze({ ...values, ...patch })))
    function build(current: Values<S>): Document {
      const currentUnit = typeof defaultUnit === "function" ? defaultUnit(current) : defaultUnit
      const doc = body(hydrate(fields, current, currentUnit), refs, tools, profile)
      return preset && isPaintRules(preset) ? withOverrides(doc, preset) : doc
    }
    return build(values)
  }
  const result = Object.freeze(
    Object.assign(draw, {
      ...(exclude && { exclude }),
      params: fields,
      style,
      profiles: presets,
      checks: Object.freeze(local),
    }),
  )
  definitions.add(result)
  return result
}

export function SVG(props: SVGProps): ElementNode
export function SVG<S extends Schema, A extends StyleSchema = {}>(
  options: Options<S, A>,
  body: Body<NoInfer<S>, NoInfer<A>>,
): ParametricDrawing<S, A>
export function SVG(options: Static, body: () => Child): Document
export function SVG(
  options: Static | Options<Schema, StyleSchema>,
  body?: Body<Schema, StyleSchema> | (() => Child),
): Document | ParametricDrawing {
  if (!("params" in options)) {
    const { prolog, ...props } = options
    if (!body) return rootElement(props)
    if ("children" in props) throw new TypeError("Supply the SVG body only once.")
    return withProlog(prolog, rootElement({ ...props, children: (body as () => Child)() }))
  }
  if (!body || "children" in options) throw new TypeError("Expected one Drawing body.")
  const { params, style = {}, rules, profiles = {}, checks = [], exclude, prolog: rawProlog, ...rest } = options
  for (const field of Object.values(params))
    if ((field.kind as string) === "color") throw new TypeError("Declare colors in Style.")
  const dynamic = isDynamic({ ...rest, ...(rawProlog !== undefined && { prolog: rawProlog }) })
  const fixed = dynamic ? undefined : sheet(rest as SVGProps)
  const fixedProlog = dynamic ? undefined : (rawProlog as Document | undefined)
  if (Object.keys(style).length)
    resolveStyle(style, Object.fromEntries(Object.entries(style).map(([k, f]) => [k, f.default])))
  const presets = Object.fromEntries(
    Object.entries(profiles).map(([key, value]) =>
      isPaintRules(value) ? [key, decodePaintRules(value)] : [key, resolveStyle(style, value)],
    ),
  )
  const resolveUnit = (values: Values<Schema>): Unit => {
    if (fixed) return fixed.unit
    const prelim = hydrate(params, values, "mm")
    const { props } = resolveSheet(rest, prelim)
    return sheet(props).unit
  }
  return define(
    params,
    style,
    checks,
    presets,
    fixed ? fixed.unit : resolveUnit,
    (p, s, tools) => {
      const { props, prolog } = dynamic
        ? resolveSheet({ ...rest, ...(rawProlog !== undefined && { prolog: rawProlog }) }, p)
        : { props: rest as SVGProps, prolog: fixedProlog }
      const canvas = fixed ?? sheet(props)
      const children = body(p, s, { ...tools, canvas, stroke: strokes(params, p) })
      const doc = withProlog(prolog, drawRoot({ ...props, children } as SVGProps, canvas))
      return rules ? withStyles(doc, { rules }) : doc
    },
    exclude,
  )
}

export type { Dimensions, SVGProps }
