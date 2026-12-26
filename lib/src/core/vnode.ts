import { resolve } from "./slot.js"
import { TransformList } from "./transform.js"
import type { RenderOptions } from "./extension.js"
import type { Props, Tag } from "./vocabulary.js"
import type { DialectElements } from "./index.js"
import type { StyleRules } from "./style.js"
import type { PathData } from "./path.js"

export type SourceLocation = Readonly<{ file: string; line: number; column: number }>
type RawSource = Readonly<{ fileName?: string; lineNumber?: number; columnNumber?: number }>
export type NodeMeta = Readonly<{
  stableKey: string
  fillable?: boolean | "mixed"
  strokeWidthLocked?: boolean
  strokeWidthParam?: string
  origin: "authored" | "derendered"
  source?: SourceLocation
}>
export type ElementNode = Readonly<{
  kind: "element"
  tag: string
  extensions?: NonNullable<RenderOptions["extensions"]>
  layer?: Readonly<{ name?: string; locked?: boolean }>
  attrs: Readonly<Record<string, unknown>>
  children: readonly VNode[]
}>
type Segment = PathData["segments"][number]
export type HandleData = Readonly<{
  id: string
  at: Readonly<Segment["from"]>
  guide?: Readonly<Pick<Segment, "from" | "to" | "curve">>
  label?: string
  vary?: readonly string[]
}>
export type VNode =
  | ElementNode
  | Readonly<{ kind: "handle"; data: HandleData }>
  | Readonly<{ kind: "definition"; node: ElementNode }>
  | Readonly<{ kind: "text" | "comment" | "cdata" | "xml-decl"; text: string }>
  | Readonly<{ kind: "style"; attrs: StyleRules }>
export type Document = VNode | readonly VNode[]
export type Child = VNode | readonly Child[] | string | number | boolean | null | undefined
export type Component<P> = (props: P) => Document
// Only the import filter registers immutable, screened nodes.
// Source hints survive edits without conferring the validation status of the old node.
export const origins = new WeakMap<ElementNode, { resource?: string; doc?: string }>()
export const imported = new WeakMap<ElementNode, { css: Record<string, string>; references: readonly string[] }>()
type Iteration = Readonly<{
  id: string | undefined
  key: string
  row: number | undefined
  nested: Iteration | undefined
  source: SourceLocation | undefined
}>
type Origin = SourceLocation | Iteration
const origin = Symbol("origin")
// Copies made only for source or Style metadata keep the authored root's Canvas.
export const roots = new WeakMap<ElementNode, ElementNode>()
export function authoredRoot(node: ElementNode): ElementNode {
  return roots.get(node) ?? node
}

type Located = VNode & { [origin]?: Origin }

export function scopeOf(node: Located) {
  const value = node[origin]
  return value && "key" in value ? value : undefined
}

export function sourceOf(node: Located) {
  const value = node[origin]
  return value && "key" in value ? value.source : value
}

function locate<T extends VNode>(node: T, value?: Origin): T {
  // Keep the immutable origin out of both attribute spreads and long-lived per-node maps.
  if (value) Object.defineProperty(node, origin, { value })
  return Object.freeze(node)
}

function copySource(source?: RawSource): SourceLocation | undefined {
  if (
    !source ||
    typeof source.fileName !== "string" ||
    typeof source.lineNumber !== "number" ||
    typeof source.columnNumber !== "number"
  )
    return undefined
  return Object.freeze({ file: source.fileName, line: source.lineNumber, column: source.columnNumber })
}

// Only trees with deferred children need a second pass at the SVG boundary.
let pending: WeakSet<readonly VNode[]> | undefined
export function defer(): readonly VNode[] {
  const marker = Object.freeze([])
  pending ??= new WeakSet()
  pending.add(marker)
  return marker
}

export function deferred(node: VNode): boolean {
  if (!pending) return false
  if (node.kind === "definition") node = node.node
  return node.kind === "element" && pending.has(node.children)
}

export function revise(
  node: ElementNode,
  {
    attrs = node.attrs,
    children = node.children,
    extensions = node.extensions,
  }: Partial<Pick<ElementNode, "attrs" | "children" | "extensions">>,
): ElementNode {
  const copy = Object.freeze([...children])
  if (pending && children.some(deferred)) pending.add(copy)
  const scope = scopeOf(node)
  const source = sourceOf(node)
  const result = locate(
    {
      ...node,
      attrs: Object.freeze({ ...attrs }),
      children: copy,
      ...(extensions && { extensions: Object.freeze([...extensions]) }),
    },
    scope ? Object.freeze({ ...scope, source }) : source,
  )
  const hint = origins.get(node)
  if (hint) origins.set(result, hint)
  return result
}

export function inheritSource(node: VNode, location: SourceLocation): VNode {
  if (node.kind === "definition") {
    const inner = inheritSource(node.node, location)
    if (inner === node.node || inner.kind !== "element") return node
    return Object.freeze({ kind: "definition", node: inner })
  }
  if (node.kind !== "element" || imported.has(node)) return node
  let changed = false
  const children = node.children.map((child) => {
    const next = inheritSource(child, location)
    if (next !== child) changed = true
    return next
  })
  const hasSource = !!sourceOf(node)
  if (hasSource && !changed) return node
  const updated = changed ? revise(node, { children }) : node
  if (changed && node.tag === "svg") roots.set(updated, authoredRoot(node))
  if (hasSource) return updated
  const scope = scopeOf(updated)
  return occurrence(updated, scope ? Object.freeze({ ...scope, source: location }) : location)
}

export function def(document: Document): VNode {
  const node = "kind" in document ? document : document.length === 1 ? document[0] : undefined
  if (node?.kind !== "element" || typeof node.attrs.id !== "string" || !node.attrs.id)
    throw new TypeError("Expected one definition with an ID.")
  return Object.freeze({ kind: "definition", node })
}

function occurrence(node: VNode, position: Origin): VNode {
  const copy = locate({ ...node }, position)
  if (node.kind === "element" && copy.kind === "element") {
    if (node.tag === "svg") roots.set(copy, authoredRoot(node))
    const evidence = imported.get(node)
    if (evidence) imported.set(copy, evidence)
    const hint = origins.get(node)
    if (hint) origins.set(copy, hint)
  }
  return copy
}

export function iteration(nodes: VNode[], children: Child, id: string | undefined, key: string, row?: number): void {
  const start = nodes.length
  flatten(children, nodes)
  for (let i = start; i < nodes.length; i++) {
    const node = nodes[i]
    if (!node) throw new TypeError("Expected a VNode.")
    const scope = Object.freeze({ id, key, row, nested: scopeOf(node), source: sourceOf(node) })
    nodes[i] = occurrence(node, scope)
  }
}

export declare namespace JSX {
  type Element = Document
  type IntrinsicElements = { [K in Tag]: Props<K> } & DialectElements
  interface ElementChildrenAttribute {
    children: unknown
  }
  interface IntrinsicAttributes {
    key?: string | number
  }
}

function flatten(value: Child, nodes: VNode[]): void {
  if (value == null || typeof value === "boolean") return
  if (typeof value === "string" || typeof value === "number") {
    if (typeof value === "number" && !Number.isFinite(value)) throw new RangeError("Expected finite text content.")
    nodes.push(Object.freeze({ kind: "text", text: String(value) }))
  } else if ("kind" in value) {
    if (pending && deferred(value)) pending.add(nodes)
    nodes.push(value)
  } else for (const child of value) flatten(child, nodes)
}

const empty: readonly VNode[] = Object.freeze([])
export function Fragment(props: { children?: Child }): readonly VNode[] {
  const child = props.children
  if (child == null) return empty
  const nodes: VNode[] = []
  flatten(child, nodes)
  return Object.freeze(nodes)
}

type Inputs = Record<string, unknown> & { children?: Child; __source?: RawSource }
export function jsx<P extends Inputs>(tag: string | Component<P>, props: P, _key?: unknown): Document {
  if (typeof tag === "function") {
    if (Object.hasOwn(props, "key")) {
      props = { ...props }
      delete props.key
    }
    return tag(props)
  }
  return element(tag, props)
}

export function element(tag: string, props: Inputs): ElementNode {
  return intrinsic(tag, props)
}

function intrinsic(tag: string, props: Inputs, source?: SourceLocation): ElementNode {
  const content = props.children
  const attrs: Record<string, unknown> = {}
  for (const name of Object.keys(props)) {
    if (name === "children" || name === "key") continue
    const value = attributeValue(name, props[name])
    if (value == null) continue
    if (name === "__proto__") Object.defineProperty(attrs, name, { value, enumerable: true })
    else attrs[name] = value
  }
  return makeElement(tag, attrs, Fragment({ children: content }), source)
}

export function attributeValue(name: string, value: unknown) {
  const input = resolve(name, value)
  const isTransform = name === "transform" || name === "patternTransform" || name === "gradientTransform"
  if (isTransform && input instanceof TransformList) return input.toString()
  if (isTransform && Array.isArray(input)) {
    if (input.length !== 6 || ![...input].every(Number.isFinite))
      throw new TypeError("Expected six finite affine coefficients.")
    return "matrix(" + input.join(" ") + ")"
  }
  if (name === "points" && Array.isArray(input) && input[0] && typeof input[0] === "object")
    return input
      .map((point: unknown) => {
        if (
          !point ||
          typeof point !== "object" ||
          !("x" in point) ||
          !("y" in point) ||
          typeof point.x !== "number" ||
          typeof point.y !== "number" ||
          !Number.isFinite(point.x) ||
          !Number.isFinite(point.y)
        )
          throw new TypeError("Invalid SVG point.")
        return point.x + "," + point.y
      })
      .join(" ")
  return Array.isArray(input) ? Object.freeze([...input]) : input
}

export function makeElement(
  tag: string,
  attrs: Record<string, unknown>,
  children: readonly VNode[] = empty,
  source?: SourceLocation,
): ElementNode {
  return locate(
    {
      kind: "element",
      tag,
      attrs: Object.freeze(attrs),
      children,
    },
    source,
  )
}

export function jsxDEV<P extends Inputs>(
  tag: string | Component<P>,
  props: P,
  key?: unknown,
  _static?: boolean,
  source?: RawSource,
  _self?: unknown,
): Document {
  const location = copySource(source)
  if (typeof tag === "string") return intrinsic(tag, props, location)
  const node = jsx(tag, props, key)
  if (!location) return node
  if ("kind" in node) return inheritSource(node, location)
  return Object.freeze(node.map((item) => inheritSource(item, location)))
}

export function createElement(tag: string | Component<Inputs>, props: Inputs | null, ...content: Child[]): Document {
  const { key, __source, __self, ...rest } = props ?? {}
  return jsxDEV(
    tag,
    content.length ? { ...rest, children: content.length === 1 ? content[0] : content } : rest,
    key,
    false,
    __source,
    __self,
  )
}

export function isPrologNode(value: unknown, index: number): value is Extract<VNode, { text: string }> {
  return (
    !!value &&
    typeof value === "object" &&
    "kind" in value &&
    "text" in value &&
    typeof value.text === "string" &&
    (value.kind === "comment" || (value.kind === "xml-decl" && index === 0))
  )
}

export function Comment({ children }: { children: string }): VNode {
  if (typeof children !== "string") throw new TypeError("Expected comment text.")
  return Object.freeze({ kind: "comment", text: children })
}
export function CDATA({ children }: { children: string }): VNode {
  if (typeof children !== "string") throw new TypeError("Expected CDATA text.")
  return Object.freeze({ kind: "cdata", text: children })
}
export function XMLDecl({
  version = "1.0",
  encoding,
  standalone,
}: {
  version?: "1.0"
  encoding?: "UTF-8"
  standalone?: "yes" | "no"
}): VNode {
  if (
    version !== "1.0" ||
    (encoding !== undefined && encoding !== "UTF-8") ||
    (standalone !== undefined && standalone !== "yes" && standalone !== "no")
  )
    throw new TypeError("Invalid XML declaration.")
  return Object.freeze({
    kind: "xml-decl",
    text: `version="${version}"${encoding ? ' encoding="UTF-8"' : ""}${standalone === undefined ? "" : ` standalone="${standalone}"`}`,
  })
}
