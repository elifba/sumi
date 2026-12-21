import { dialects, type RenderOptions } from "./extension.js"
import { transforms, type Transform } from "./transform.js"
import { decimal, length, list } from "./number.js"
import { declarations, isGeometric, paint, type Rule } from "./style.js"
import { parsePath, type PathData } from "./path.js"
import { attribute, tagName, type Tag } from "./vocabulary.js"
import {
  element,
  imported,
  sourceOf,
  scopeOf,
  type Document,
  type ElementNode,
  type HandleData,
  type NodeMeta,
  type VNode,
} from "./vnode.js"

type Leaf = Extract<VNode, { text: string }>
export type Occurrence = {
  kind: "element"
  tag: string
  original: ElementNode
  path?: PathData
  points?: readonly number[]
  viewBox?: readonly number[]
  transforms?: readonly Transform[]
  strokeWidth?: number
  dash?: readonly number[]
  css: Record<string, string>
  attrs: Record<string, string>
  children: (Leaf | Occurrence)[]
  meta: NodeMeta
}
export type PreRender = {
  precision: number
  prolog: Leaf[]
  root: Occurrence
  original: ElementNode
  ids: Map<string, Occurrence>
  handles: ReadonlyMap<string, { data: HandleData; ancestors: readonly Occurrence[] }>
  rules: Rule[]
  warnings: string[]
}

function resolve(name: string, scope: string[]): string {
  let index = scope.length
  const relative = name.startsWith("./") || name.startsWith("../")
  if (name.startsWith("./")) name = name.slice(2)
  else
    while (name.startsWith("../")) {
      name = name.slice(3)
      if (--index < 0) throw new TypeError("ID scope escapes the document.")
    }
  if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(name)) throw new TypeError(`Invalid ID ${name}.`)
  const prefix = relative && index ? scope[index - 1] : undefined
  if (!prefix) return name
  return prefix.startsWith("-") ? name + prefix : prefix + "_" + name
}

function childScope(node: VNode, parent: string[]): string[] {
  let step = scopeOf(node)
  if (!step) return parent
  const scope = [...parent]
  while (step) {
    const prefix = step.id === undefined ? (scope.at(-1) ?? "") : resolve(step.id, scope)
    const name = prefix + "-" + step.key
    scope.push(name)
    if (step.row !== undefined) scope.push(name + "-" + step.row)
    step = step.nested
  }
  return scope
}

function xml(text: string): string {
  if (typeof text !== "string" || /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(text))
    throw new TypeError("Invalid XML text.")
  return text
}

function leaf(node: Leaf): Leaf {
  const text = xml(node.text)
  if (node.kind === "comment" && (text.includes("--") || text.endsWith("-")))
    throw new TypeError("Invalid XML comment.")
  if (node.kind === "cdata" && text.includes("]]>")) throw new TypeError("Invalid CDATA.")
  if (node.kind === "xml-decl" && !/^version="1\.0"(?: encoding="UTF-8")?(?: standalone="(?:yes|no)")?$/.test(text))
    throw new TypeError("Invalid XML declaration.")
  return node
}

function format(tag: Tag, key: string, value: unknown, scope: string[], precision: number): string {
  const kind = attribute(tag, key)
  if (!kind) throw new TypeError(`Unknown attribute ${key} on <${tag}>.`)
  if (kind === "length") {
    const text = length(value, precision)
    if (
      ["width", "height", "r", "rx", "ry", "stroke-width"].includes(key) &&
      (typeof value === "number" ? value : parseFloat(String(value))) < 0
    )
      throw new RangeError(`Negative ${key}.`)
    return text
  }
  if (kind === "list") return list(value, precision).text
  if (kind === "number" && typeof value === "number") return decimal(value, precision)
  if (kind === "class" && Array.isArray(value)) value = value.filter((item) => item !== false && item != null).join(" ")
  if (typeof value !== "string" || kind === "number") throw new TypeError(`Invalid ${key} value.`)
  if ((key === "fill" || key === "stroke") && value.startsWith("url(#") && value.endsWith(")"))
    return "url(#" + resolve(value.slice(5, -1), scope) + ")"
  if (key === "filter" && !/^drop-shadow\(-?[0-9.]+px -?[0-9.]+px [0-9.]+px rgba\([0-9., ]+\)\)$/.test(value))
    throw new TypeError("Expected a drop shadow.")
  if (kind === "paint") return paint(value)
  if (key === "id") return resolve(value, scope)
  if (key === "href" || key === "xlink:href") {
    if (!value.startsWith("#")) throw new TypeError("Expected a local reference.")
    return "#" + resolve(value.slice(1), scope)
  }
  if (key === "mask" || key === "clip-path") {
    if (!value.startsWith("url(#") || !value.endsWith(")")) throw new TypeError(`Expected a local ${key} reference.`)
    return "url(#" + resolve(value.slice(5, -1), scope) + ")"
  }
  if (
    (key === "xmlns" && value !== "http://www.w3.org/2000/svg") ||
    (key === "xmlns:xlink" && value !== "http://www.w3.org/1999/xlink") ||
    (key.startsWith("xmlns:") && (!value || /\s/.test(value) || /^xmlns:xml/i.test(key)))
  )
    throw new TypeError(`Invalid ${key} namespace.`)
  return xml(value)
}

function accepts(tag: string, child: string): boolean {
  if (tag === "title" || tag === "desc") return false
  if (child === "title" || child === "desc") return true
  if (tag === "radialGradient") return child === "stop"
  if (child === "stop") return false
  if (child === "textPath") return tag === "text"
  if (tag === "text" || tag === "tspan" || tag === "textPath") return child === "tspan"
  return child !== "tspan" && ["svg", "g", "defs", "symbol", "mask", "clipPath", "pattern"].includes(tag)
}

function checkReferences(root: Occurrence, ids: Map<string, Occurrence>): void {
  const active = new Set<Occurrence>()
  const done = new Map<Occurrence, { count: number; depth: number }>()
  function visit(node: Occurrence, level: number): { count: number; depth: number } {
    // Only named elements can be reached again through a reference.
    const named = node.attrs.id
    if (named) {
      if (active.has(node)) throw new TypeError("Cyclic SVG reference.")
      const known = done.get(node)
      if (known) return known
      active.add(node)
    }
    if (level >= 128) throw new RangeError("SVG reference depth limit exceeded.")
    let count = 1,
      depth = 1
    function follow(next: Occurrence): void {
      const subtree = visit(next, level + 1)
      count += subtree.count
      depth = Math.max(depth, subtree.depth + 1)
      if (count > 200000 || depth > 128) throw new RangeError("SVG expansion limit exceeded.")
    }
    const { tag, attrs, children } = node
    let fillable: NodeMeta["fillable"] = node.path?.closed
    if (["rect", "circle", "ellipse", "polygon"].includes(tag)) fillable = true
    if (["line", "polyline"].includes(tag)) fillable = false
    function include(value: boolean | "mixed") {
      fillable = fillable === undefined || fillable === value ? value : "mixed"
    }
    for (const child of children) {
      if (child.kind !== "element") continue
      follow(child)
      if (!["defs", "mask", "symbol", "clipPath"].includes(child.tag) && child.meta.fillable !== undefined)
        include(child.meta.fillable)
    }
    const href = attrs.href ?? attrs["xlink:href"]
    if (tag === "textPath" && !href) throw new TypeError("Missing text path.")
    if (tag === "use" && !href) throw new TypeError("Missing use reference.")
    const mask = (node.css.mask ?? attrs.mask)?.slice(4, -1)
    const clip = (node.css["clip-path"] ?? attrs["clip-path"])?.slice(4, -1)
    const fill = attrs.fill?.startsWith("url(#") ? attrs.fill.slice(4, -1) : undefined
    const stroke = attrs.stroke?.startsWith("url(#") ? attrs.stroke.slice(4, -1) : undefined
    const extra = imported.get(node.original)?.references
    if (fill || stroke || mask || clip || extra?.length || attrs["xlink:href"]) {
      for (const ref of new Set([fill, stroke, attrs.href, attrs["xlink:href"], mask, clip, ...(extra ?? [])])) {
        if (ref) reference(ref)
      }
    } else if (href) reference(href)
    function reference(ref: string) {
      const target = ids.get(ref.slice(1))
      if (!target) throw new TypeError(`Unresolved reference ${ref}.`)
      if ((ref === fill || ref === stroke) && !["radialGradient", "linearGradient", "pattern"].includes(target.tag))
        throw new TypeError("Expected a paint server.")
      if (tag === "textPath" && ref === href && target.tag !== "path") throw new TypeError("Expected a text path.")
      if (ref === mask && target.tag !== "mask") throw new TypeError("Expected a mask.")
      if (ref === clip && target.tag !== "clipPath") throw new TypeError("Expected a clipPath.")
      follow(target)
      if (ref === href && target.meta.strokeWidthLocked) inheritLock(node, target.meta)
      if (ref === href && target.meta.fillable !== undefined) include(target.meta.fillable)
    }
    if (fillable !== undefined) node.meta = { ...node.meta, fillable }
    const result = { count, depth }
    if (named) {
      active.delete(node)
      done.set(node, result)
    }
    return result
  }
  visit(root, 0)
}

function inheritLock(node: Occurrence, parent: NodeMeta): void {
  node.meta = {
    ...node.meta,
    strokeWidthLocked: true,
    ...(parent.strokeWidthParam && { strokeWidthParam: parent.strokeWidthParam }),
  }
}

function specificity({ selector }: Rule): number {
  return selector.startsWith("#") ? 3 : selector.startsWith(".") ? 2 : selector === "*" ? 0 : 1
}
function cascade(root: Occurrence, rules: Rule[]): void {
  const sorted = rules.toSorted((a, b) => specificity(a) - specificity(b))
  function visit(node: Occurrence, parent?: NodeMeta): void {
    if (parent?.strokeWidthLocked && node.attrs["stroke-width"] === undefined) inheritLock(node, parent)
    const classes = sorted.length ? node.attrs.class?.split(/\s+/) : undefined
    for (const { selector, strokeWidth, dash, declarations: values } of sorted) {
      if (
        selector === "*" ||
        selector === node.tag ||
        (selector.startsWith(".") && classes?.includes(selector.slice(1))) ||
        (node.attrs.id && selector === "#" + node.attrs.id)
      ) {
        if (node.meta.strokeWidthLocked && values["stroke-width"] !== undefined)
          throw new TypeError(`Cannot override the geometric stroke width on ${node.meta.stableKey}.`)
        if (strokeWidth !== undefined) node.strokeWidth = strokeWidth
        if (dash) node.dash = dash
        else if (values["stroke-dasharray"] !== undefined) delete node.dash
        Object.assign(node.css, values)
      }
    }
    for (const child of node.children) if (child.kind === "element") visit(child, node.meta)
  }
  visit(root)
}

export function preRender(
  document: Document,
  { precision = 4, extensions: extra = [] }: RenderOptions = {},
): PreRender {
  if (!Number.isInteger(precision) || precision < 0 || precision > 100)
    throw new RangeError("Precision must be an integer from 0 to 100.")
  const nodes = "kind" in document ? [document] : document
  const original = nodes.at(-1)
  if (original?.kind !== "element" || original.tag !== "svg") throw new TypeError("Expected one SVG root.")
  const prolog = nodes.slice(0, -1).map((node, i) => {
    if (node.kind !== "comment" && !(node.kind === "xml-decl" && i === 0))
      throw new TypeError("Invalid document prolog.")
    return leaf(node)
  })
  const extensions = [...(original.extensions ?? []), ...extra]
  const grammar = dialects(original, extensions)
  let tree = normalize(grammar.document, precision, prolog, grammar)
  if (!extensions.length) return tree
  protect(tree.root)
  for (const { transform } of extensions) {
    if (!transform) continue
    const root = transform(tree)
    if (root.tag !== "svg") throw new TypeError("Expected one SVG root.")
    if (root !== tree.root.original) {
      tree = normalize(root, precision, prolog, grammar)
      protect(tree.root)
    }
  }
  for (const extension of extensions) extension.validate?.(tree)
  for (const extension of extensions) if (extension.lint) tree.warnings.push(...extension.lint(tree))
  return { ...tree, original }
}

// Hooks replace immutable subtrees. In-place edits would bypass the next validation pass.
function protect(node: Occurrence): void {
  for (const child of node.children) if (child.kind === "element") protect(child)
  Object.freeze(node.meta)
  Object.freeze(node.css)
  Object.freeze(node.attrs)
  Object.freeze(node.children)
  Object.freeze(node)
}

function signature(node: Occurrence): unknown {
  const values = Object.keys(node.attrs)
    .toSorted()
    .map((key) => [key, node.attrs[key], node.original.attrs[key]])
  return [node.tag, values, node.children.map((child) => (child.kind === "element" ? signature(child) : child))]
}

function normalize(
  original: ElementNode,
  precision: number,
  prolog: Leaf[],
  grammar: ReturnType<typeof dialects>,
): PreRender {
  for (const [name, uri] of Object.entries(grammar.namespaces))
    if (original.attrs[name] !== uri) throw new TypeError(`Missing dialect namespace ${name}.`)
  const ids = new Map<string, Occurrence>()
  const handles = new Map<string, { data: HandleData; ancestors: readonly Occurrence[] }>()
  const ancestors: Occurrence[] = []
  const definitions = new Map<string, { node: Occurrence; rules: Rule[] }>()
  const collected: Occurrence[] = []
  const rules: Rule[] = []
  let locked = false
  const xlink = original.attrs["xmlns:xlink"]
  function visit(node: ElementNode, scope: string[], path: string): Occurrence {
    const { tag } = node
    const external = imported.get(node)
    if (!external && !tagName(tag) && !grammar.elements.has(tag))
      throw new TypeError(`Unsupported SVG element <${tag}>.`)
    const attrs: Record<string, string> = {}
    const lists: Pick<Occurrence, "points" | "viewBox" | "dash"> = {}
    let data: PathData | undefined
    let operations: readonly Transform[] | undefined
    const stroke = node.attrs["stroke-width"]
    const bound = isGeometric(stroke) ? stroke : undefined
    if (bound) locked = true
    for (const key of Object.keys(node.attrs)) {
      const value = node.attrs[key]
      if (key === "doc" && !external) {
        if (typeof value !== "string") throw new TypeError("Expected plain text for doc.")
        continue
      }
      // Preserve source annotations on SVG round trips, but keep them out of composed artwork.
      if (external && key === "_:doc" && !imported.has(original)) continue
      if (!external && key === "xlink:href" && !xlink) throw new TypeError("Declare xmlns:xlink on the root.")
      if (
        key === "transform" ||
        (tag === "pattern" && key === "patternTransform") ||
        (external && key === "gradientTransform")
      ) {
        const parsed = transforms(value, precision)
        attrs[key] = parsed.text
        if (key === "transform") operations = parsed.operations
      } else if (
        (key === "viewBox" || key === "points" || (key === "stroke-dasharray" && value !== "none")) &&
        tagName(tag) &&
        attribute(tag, key) === "list"
      ) {
        const { text, values } = list(value, precision)
        if (key === "stroke-dasharray") {
          if (external?.css[key] === undefined) lists.dash = values
        } else {
          if (key === "viewBox" ? values.length !== 4 : values.length % 2) throw new TypeError(`Invalid ${key}.`)
          lists[key] = values
        }
        attrs[key] = text
      } else if (external && key !== "d") {
        if (typeof value !== "string") throw new TypeError("Invalid imported attribute.")
        const kind = tagName(tag) ? attribute(tag, key) : undefined
        if (
          tagName(tag) &&
          (kind === "length" || kind === "list") &&
          !(key === "stroke-dasharray" && value === "none") &&
          !(key === "letter-spacing" && value === "normal")
        )
          attrs[key] = format(tag, key, value, scope, precision)
        else if (kind === "number" && value !== "inherit") attrs[key] = decimal(Number(value), precision)
        else attrs[key] = xml(value)
      } else if (grammar.attributes.has(key) || !tagName(tag)) {
        if (!grammar.attributes.has(key) || typeof value !== "string")
          throw new TypeError(`Invalid dialect attribute ${key}.`)
        attrs[key] = xml(value)
      } else if (tag === "path" && key === "d") {
        data = parsePath(value, precision)
        attrs.d = data.text
      } else attrs[key] = format(tag, key, key === "stroke-width" && bound ? bound.width : value, scope, precision)
    }
    if (node.layer) {
      for (const annotate of grammar.layers) {
        for (const [key, value] of Object.entries(annotate(node.layer))) {
          if (!grammar.attributes.has(key) || typeof value !== "string")
            throw new TypeError(`Invalid dialect attribute ${key}.`)
          attrs[key] = xml(value)
        }
      }
    }
    const { id } = attrs
    const stableKey = id ? "#" + id : path
    if (id) scope = [...scope, id]
    const source = sourceOf(node)
    const result: Occurrence = {
      kind: "element",
      tag,
      original: node,
      ...lists,
      ...(data && { path: data }),
      ...(operations && { transforms: operations }),
      ...(bound ? { strokeWidth: bound.width } : typeof stroke === "number" ? { strokeWidth: stroke } : {}),
      css: { ...external?.css },
      attrs,
      children: [],
      meta: {
        stableKey,
        origin: external ? "derendered" : "authored",
        ...(source && { source }),
        ...(bound && { strokeWidthLocked: true }),
        ...(bound?.param && { strokeWidthParam: bound.param }),
      },
    }
    if (!node.children.length) return result
    const counts = new Map<string, number>()
    for (const child of node.children)
      if (child.kind === "element") counts.set(child.tag, (counts.get(child.tag) ?? 0) + 1)
    const seen = new Map<string, number>()
    ancestors.push(result)
    for (const child of node.children) {
      if (child.kind === "handle") {
        const key = resolve(child.data.id, childScope(child, scope))
        if (handles.has(key)) throw new TypeError("Duplicate Handle ID " + key + ".")
        handles.set(key, { data: child.data, ancestors: [...ancestors] })
      } else if (child.kind === "definition") {
        if (!accepts(tag, "defs") || !accepts("defs", child.node.tag) || child.node.tag === "metadata")
          throw new TypeError(`Cannot put a definition in <${tag}>.`)
        const start = rules.length
        const position = collected.length
        const item = visit(child.node, childScope(child.node, childScope(child, scope)), "/svg/defs")
        const key = item.attrs.id
        if (!key) throw new TypeError("Missing definition ID.")
        const existing = definitions.get(key)
        if (existing) {
          if (
            JSON.stringify([signature(item), rules.splice(start)]) !==
            JSON.stringify([signature(existing.node), existing.rules])
          )
            throw new TypeError(`Conflicting definition ${key}.`)
        } else {
          definitions.set(key, { node: item, rules: rules.slice(start) })
          collected.splice(position, 0, item)
        }
      } else if (child.kind === "style") {
        if (!accepts(tag, "style")) throw new TypeError(`Cannot put Style in <${tag}>.`)
        for (let [selector, block] of Object.entries(child.attrs)) {
          if (selector.startsWith("#")) selector = "#" + resolve(selector.slice(1), childScope(child, scope))
          else if (selector !== "*" && !tagName(selector) && !/^\.[A-Za-z_][\w-]*$/.test(selector))
            throw new TypeError(`Unsupported selector ${selector}.`)
          rules.push({
            selector,
            declarations: declarations(block, precision),
            ...(block.strokeWidth !== undefined && { strokeWidth: block.strokeWidth }),
            ...(Array.isArray(block.dash) && { dash: block.dash }),
          })
        }
      } else if (child.kind === "element") {
        if (child.tag === "metadata" && node !== original) throw new TypeError("Expected root metadata.")
        if (!external && !grammar.elements.has(tag) && !accepts(tag, child.tag))
          throw new TypeError(`Cannot put <${child.tag}> in <${tag}>.`)
        const index = seen.get(child.tag) ?? 0
        seen.set(child.tag, index + 1)
        result.children.push(
          visit(
            child,
            childScope(child, scope),
            stableKey + "/" + child.tag + (counts.get(child.tag) === 1 ? "" : `[${index}]`),
          ),
        )
      } else {
        if (
          child.kind === "xml-decl" ||
          (!external &&
            !grammar.elements.has(tag) &&
            !["title", "desc", "text", "tspan", "textPath"].includes(tag) &&
            child.kind !== "comment" &&
            child.text.trim())
        )
          throw new TypeError(`Invalid content in <${tag}>.`)
        result.children.push(leaf(child))
      }
    }
    ancestors.pop()
    return result
  }
  const root = visit(original, [], "/svg")
  if (definitions.size) {
    let defs = root.children.find(
      (child) => child.kind === "element" && child.tag === "defs" && !Object.keys(child.attrs).length,
    )
    if (defs?.kind !== "element") {
      defs = visit(element("defs", {}), [], "/svg/defs")
      root.children.unshift(defs)
    }
    for (const entry of collected) defs.children.push(entry)
  }
  function register(node: Occurrence): void {
    const { id } = node.attrs
    if (id) {
      if (ids.has(id)) throw new TypeError(`Duplicate ID ${id}.`)
      ids.set(id, node)
    }
    for (const child of node.children) if (child.kind === "element") register(child)
  }
  register(root)
  checkReferences(root, ids)
  if (locked || rules.length) cascade(root, rules)
  return { precision, prolog, original, root, ids, handles, rules, warnings: [] }
}
