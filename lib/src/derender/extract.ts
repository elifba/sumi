import {
  element,
  preRender,
  presentation,
  type Document,
  type ElementNode,
  type Occurrence,
  type VNode,
} from "../core/index.js"
import { imported } from "../core/vnode.js"
import { maxSize, sanitize } from "./sanitize.js"

export function references(node: ElementNode): string[] {
  const refs = (imported.get(node)?.references ?? []).map((ref) => ref.slice(1))
  for (const key of ["aria-labelledby", "aria-describedby"]) {
    const value = node.attrs[key]
    if (typeof value === "string") refs.push(...value.split(/\s+/).filter(Boolean))
  }
  return refs
}

function copy(node: Occurrence, inherited: Record<string, unknown>, prefix = ""): ElementNode {
  const attrs: Record<string, unknown> = { ...inherited, ...node.original.attrs }
  if (inherited["_:doc"] && node.original.attrs["_:doc"])
    attrs["_:doc"] = [inherited["_:doc"], node.original.attrs["_:doc"]].join("\n")
  // Materialize the matched rules because ancestor selectors no longer have their context.
  if (Object.keys(node.css).length)
    attrs.style = Object.entries(node.css)
      .map(([name, value]) => name + ":" + value)
      .join(";")
  if (prefix) {
    for (const [key, value] of Object.entries(attrs)) {
      if (typeof value !== "string") continue
      if (key === "id") attrs[key] = prefix + value
      else if (key === "href" || key === "xlink:href") attrs[key] = "#" + prefix + value.slice(1)
      else if (key === "aria-labelledby" || key === "aria-describedby")
        attrs[key] = value.replace(/\S+/g, (id) => prefix + id)
      else if (["fill", "stroke", "mask", "clip-path", "style"].includes(key))
        attrs[key] = value.replaceAll("url(#", "url(#" + prefix)
    }
  }
  const children: VNode[] = []
  for (const child of node.children) {
    if (child.kind !== "element") children.push(child)
    else if (child.tag !== "style") children.push(copy(child, {}, prefix))
  }
  return element(node.tag, { ...attrs, children })
}

type Selection = { target: string; styles?: "local" | "computed" }

export function extract(document: Document, selection: string | Selection): Document {
  const { target, styles = "computed" } = typeof selection === "string" ? { target: selection } : selection
  if (styles !== "computed" && styles !== "local") throw new TypeError("Invalid SVG style selection.")
  let verified = sanitize(document)
  if (styles === "local") {
    // Validate the entire input before excluding editor styles. Resolve the remaining CSS and references again.
    function local(node: VNode): VNode {
      if (node.kind !== "element" || (node.attrs.id && "#" + node.attrs.id === target)) return node
      return {
        ...node,
        children: node.children.filter((child) => child.kind !== "element" || child.tag !== "style").map(local),
      }
    }
    verified = sanitize("kind" in verified ? local(verified) : verified.map(local))
  }
  const { root, ids, prolog } = preRender(verified)
  const selected = target.startsWith("#") && ids.get(target.slice(1))
  if (!selected) throw new TypeError(`Unknown SVG target ${target}.`)
  if (selected === root) return verified
  const parents = new Map<Occurrence, Occurrence>()
  function index(node: Occurrence): void {
    for (const child of node.children)
      if (child.kind === "element") {
        parents.set(child, node)
        index(child)
      }
  }
  index(root)
  let docSize = 0
  function inherited(node: Occurrence, detached = false): Record<string, unknown> {
    const attrs: Record<string, unknown> = {}
    const docs: string[] = []
    for (let parent = parents.get(node); parent; parent = parents.get(parent)) {
      const text = parent.attrs["_:doc"]
      if (detached && parent !== root && text) {
        if ((docSize += text.length) > maxSize) throw new RangeError("SVG work limit exceeded.")
        docs.push(text)
      }
      for (const [key, value] of Object.entries({ ...parent.original.attrs, ...parent.css })) {
        if (Object.hasOwn(attrs, key) || ["visibility", "display", "opacity", "overflow"].includes(key)) continue
        if (
          (styles === "computed" && Object.hasOwn(presentation, key)) ||
          (key.startsWith("xmlns:") && parent !== root)
        )
          attrs[key] = value
      }
    }
    if (docs.length) attrs["_:doc"] = docs.toReversed().join("\n")
    return attrs
  }
  const needed = new Set<Occurrence>()
  const pending = [selected]
  for (const node of pending) {
    if (needed.has(node)) continue
    needed.add(node)
    for (const child of node.children) if (child.kind === "element") pending.push(child)
    const refs = references(node.original)
    if (!needed.has(parents.get(node) ?? root)) {
      const paint = inherited(node)
      for (const key of ["fill", "stroke"]) {
        const value = node.css[key] ?? node.original.attrs[key] ?? paint[key]
        if (typeof value === "string" && value.startsWith("url(#")) refs.push(value.slice(5, -1))
      }
    }
    for (const id of refs) {
      const dep = ids.get(id)
      if (!dep) throw new TypeError(`Unknown SVG dependency #${id}.`)
      pending.push(dep)
    }
  }
  const dependencies: ElementNode[] = []
  for (const node of ids.values()) {
    const parent = parents.get(node)
    if (node !== selected && needed.has(node) && !(parent && needed.has(parent)))
      dependencies.push(copy(node, inherited(node, true)))
  }
  const children = [
    ...(dependencies.length ? [element("defs", { children: dependencies })] : []),
    copy(selected, inherited(selected, true)),
  ]
  const attrs: Record<string, unknown> = { ...root.original.attrs }
  for (const key of Object.keys(presentation)) delete attrs[key]
  delete attrs.style
  delete attrs.display
  delete attrs.visibility
  return sanitize([...prolog, element("svg", { ...attrs, children })])
}

type Fragment = string | (Selection & { prefix?: string }) | { prefix: string; target?: never }

export function fragment(document: Document, options?: Fragment): ElementNode {
  if (typeof options === "object" && options.target === undefined && options.prefix === undefined)
    throw new TypeError("Expected a target or prefix.")
  let result =
    options === undefined || (typeof options === "object" && options.target === undefined)
      ? document
      : extract(document, options)
  if (typeof options === "object" && options.prefix !== undefined) {
    if (
      typeof options.prefix !== "string" ||
      !/^[A-Za-z][A-Za-z0-9-]*$/.test(options.prefix) ||
      options.prefix.length > 128
    )
      throw new TypeError("Invalid SVG ID prefix.")
    result = sanitize(copy(preRender(result).root, {}, options.prefix + "-"))
  }
  const root = "kind" in result ? result : result.at(-1)
  if (root?.kind !== "element") throw new TypeError("Expected an SVG document.")
  return root
}
