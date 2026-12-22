import { SVG as root, sheet, type SVGProps, type Dimensions } from "./component/index.js"
import { Fragment, geometric, type Child, type Document, type ElementNode } from "./core/index.js"
import { Paper } from "./canvas/index.js"
import { define, type Drawing } from "./matrix/drawing.js"
import { type RenderContext } from "./matrix/handle.js"
import { edits, type Appearance, type References, type Edits } from "./matrix/appearance.js"
import { isLength, type Inputs, type Schema, type Values, type Length, type Numeric } from "./matrix/param.js"
import type { SceneCheck } from "./matrix/check.js"

type Static = SVGProps & { prolog?: Document }
type Dynamic<S extends Schema> = Omit<Extract<SVGProps, { size: Dimensions }>, "size"> & {
  size: (p: Inputs<S>) => Dimensions
}
type Options<S extends Schema, A extends Appearance> = (SVGProps | Dynamic<NoInfer<S>>) & {
  params: S
  style?: A
  profiles?: Readonly<Record<string, Edits<NoInfer<A>>>>
  exclude?: (values: Values<NoInfer<S>>) => boolean
  checks?: readonly SceneCheck<Values<NoInfer<S>>>[]
  prolog?: Document
  children?: never
}
type Stroke<S extends Schema> = {
  readonly [K in keyof S as S[K] extends Numeric<Length> ? K : never]: ReturnType<typeof geometric>
}
type Tools<S extends Schema> = RenderContext<S> & { canvas: ReturnType<typeof sheet>; stroke: Stroke<S> }
type Body<S extends Schema, A extends Appearance> = (p: Inputs<S>, s: References<A>, tools: Tools<S>) => Child

function strokes<S extends Schema>(schema: S, values: Inputs<S>): Stroke<S>
function strokes(schema: Schema, values: Inputs<Schema>): Readonly<Record<string, ReturnType<typeof geometric>>> {
  const result = Object.create(null)
  for (const [key, field] of Object.entries(schema))
    if (isLength(field)) {
      Object.defineProperty(result, key, { enumerable: true, get: () => geometric(Number(values[key]), key) })
    }
  return Object.freeze(result)
}
function document(prolog: Document | undefined, node: ElementNode): Document {
  if (prolog === undefined) return node
  const nodes = Fragment({ children: prolog })
  if (nodes.some((child, i) => child.kind !== "comment" && (i !== 0 || child.kind !== "xml-decl")))
    throw new TypeError("Invalid SVG prolog.")
  return Object.freeze([...nodes, node])
}
export function SVG(props: SVGProps): ElementNode
export function SVG<S extends Schema, A extends Appearance = {}>(
  options: Options<S, A>,
  body: Body<NoInfer<S>, NoInfer<A>>,
): Drawing<S, A>
export function SVG(options: Static, body: () => Child): Document
export function SVG(
  options: Static | Options<Schema, Appearance>,
  body?: Body<Schema, Appearance> | (() => Child),
): Document | Drawing {
  if (!("params" in options)) {
    const { prolog, ...props } = options
    if (!body) return root(props)
    if ("children" in props) throw new TypeError("Supply the SVG body only once.")
    return document(prolog, root({ ...props, children: (body as () => Child)() }))
  }
  if (!body || "children" in options) throw new TypeError("Expected one Drawing body.")
  const { params, style = {}, profiles = {}, checks = [], exclude, prolog, ...props } = options
  for (const field of Object.values(params))
    if ((field.kind as string) === "color") throw new TypeError("Declare colors in Style.")
  const unit =
    props.canvas?.unit ??
    props.unit ??
    (typeof props.paper === "string" ? Paper[props.paper]?.unit : props.paper?.unit) ??
    "mm"
  edits(style, Object.fromEntries(Object.entries(style).map(([k, f]) => [k, f.default])))
  const presets = Object.fromEntries(Object.entries(profiles).map(([key, v]) => [key, edits(style, v)]))
  return define(
    params,
    style,
    checks,
    presets,
    unit,
    (p, s, tools) => {
      const resolved = typeof props.size === "function" ? { ...props, size: props.size(p) } : props
      const canvas = sheet(resolved as SVGProps)
      const children = body(p, s, { ...tools, canvas, stroke: strokes(params, p) })
      return document(prolog, root({ ...resolved, children } as SVGProps))
    },
    exclude,
  )
}
