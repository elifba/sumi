import type { RenderOptions } from "./extension.js"
import { preRender, type Occurrence, type PreRender } from "./normalize.js"
import { revise, type Document, type ElementNode } from "./vnode.js"

// Keep percentages relative to the original viewport and metadata on the outer root.
export function nestSVG(original: ElementNode, viewport: ElementNode["attrs"]) {
  const metadata = [],
    children = []
  for (const child of original.children) {
    if (child.kind === "element" && child.tag === "metadata") metadata.push(child)
    else children.push(child)
  }
  const sheet = revise(original, { attrs: { ...original.attrs, ...viewport }, children })
  const namespaces = Object.fromEntries(
    Object.entries(original.attrs).filter(([key]) => key === "xmlns" || key.startsWith("xmlns:")),
  )
  return { metadata, namespaces, sheet }
}

function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\r", "&#13;")
}

function qualified(key: string): string {
  return key.includes(":") ? key.replace(":", "\0") : "\0" + key
}
export function attributeOrder(attrs: Readonly<Record<string, unknown>>, imported: boolean): string[] {
  const keys = Object.keys(attrs)
  const priority: string[] = []
  const rest: string[] = []
  for (const key of keys) {
    if (key.startsWith("xmlns:")) priority.push(key)
    else if (key !== "xmlns" && key !== "id" && key !== "href" && key !== "xlink:href" && key !== "class")
      rest.push(key)
  }
  if (imported) {
    const keyed = rest.map((key) => [key, qualified(key)] as const)
    keyed.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
    rest.length = 0
    for (const [key] of keyed) rest.push(key)
  }
  if (rest.length === keys.length) return rest
  priority.sort()
  if (Object.hasOwn(attrs, "xmlns")) priority.unshift("xmlns")
  for (const key of ["id", "href", "xlink:href", "class"]) if (Object.hasOwn(attrs, key)) priority.push(key)
  return priority.concat(rest)
}

function attributes({ attrs, meta }: Occurrence): string[] {
  const parts: string[] = []
  for (const key of attributeOrder(attrs, meta.origin === "derendered")) {
    let value = attrs[key]
    if (value === undefined) continue
    if (/[&<>"\r\n\t]/.test(value))
      value = escape(value).replaceAll('"', "&quot;").replaceAll("\n", "&#10;").replaceAll("\t", "&#9;")
    parts.push(key + '="' + value + '"')
  }
  return parts
}

export function cssText(rules: PreRender["rules"]): string {
  const lines: string[] = []
  for (const { selector, declarations } of rules) {
    lines.push("    " + selector + " {")
    for (const [name, value] of Object.entries(declarations)) lines.push(`      ${name}: ${value};`)
    lines.push("    }")
  }
  return lines.join("\n")
}

type Content = Occurrence["children"][number] | { kind: "style"; text: string }

export function content(root: Occurrence, rules?: PreRender["rules"]): Content[] {
  if (!rules) return root.children
  if (root.meta.origin !== "authored") {
    if (!rules.length) return root.children
    return [{ kind: "style", text: cssText(rules) }, ...root.children]
  }
  const order = ["title", "desc", "metadata", "defs"]
  const head: Occurrence[] = []
  const body: Occurrence["children"] = []
  for (const child of root.children) {
    if (child.kind === "element" && order.includes(child.tag)) head.push(child)
    else body.push(child)
  }
  head.sort((a, b) => order.indexOf(a.tag) - order.indexOf(b.tag))
  if (!head.length && !rules.length) return body
  const ordered: Content[] = head
  if (rules.length) ordered.push({ kind: "style", text: cssText(rules) })
  return ordered.concat(body)
}

function render(
  node: Occurrence["children"][number],
  indent: string,
  preserve: boolean,
  out: string[],
  rules?: PreRender["rules"],
): void {
  if (node.kind === "text") {
    out.push(indent + escape(node.text))
    return
  }
  if (node.kind === "comment") {
    out.push(indent + "<!--" + node.text + "-->")
    return
  }
  if (node.kind === "cdata") {
    out.push(indent + "<![CDATA[" + node.text + "]]>")
    return
  }
  if (node.kind === "xml-decl") {
    out.push("<?xml " + node.text + "?>")
    return
  }
  if (node.kind !== "element") throw new TypeError("Invalid node.")
  const { tag, attrs, children } = node
  const start = indent + "<" + tag
  const end = children.length || rules?.length ? ">" : "/>"
  const parts = attributes(node)
  let open = start + (parts.length ? " " + parts.join(" ") : "") + end
  if (parts.length && open.length > 120 && /^.{121}/su.test(open))
    open = [start, ...parts.map((s) => indent + "  " + s), indent + end].join("\n")
  if (end === "/>") {
    out.push(open)
    return
  }
  const inline =
    preserve ||
    attrs["xml:space"] === "preserve" ||
    tag === "text" ||
    tag === "tspan" ||
    children.some((child) => child.kind === "text" || child.kind === "cdata")
  const prefix = inline ? "" : indent + "  "
  if (inline) {
    const inner: string[] = [open]
    for (const child of content(node, rules)) {
      if (child.kind === "style") inner.push("  <style>" + escape(child.text) + "  </style>")
      else render(child, prefix, true, inner)
    }
    inner.push("</" + tag + ">")
    out.push(inner.join(""))
    return
  }
  out.push(open)
  for (const child of content(node, rules)) {
    if (child.kind === "style") out.push("  <style>", escape(child.text), "  </style>")
    else render(child, prefix, false, out)
  }
  out.push(indent + "</" + tag + ">")
}

export type RenderedSVG = PreRender & { readonly svg: string }
type Image = { svg: string; width: string | undefined; height: string | undefined }
const images = new WeakMap<RenderedSVG, Image>()

// Keep the bytes and physical size together even if a host edits the inspection tree.
export function rendered(result: RenderedSVG): Image {
  const image = images.get(result)
  if (!image) throw new TypeError("Expected the result of renderSVG.")
  return image
}

export function renderSVG(document: Document, options?: RenderOptions): RenderedSVG {
  const tree = preRender(document, options)
  const result = Object.freeze({ ...tree, svg: serialize(tree) })
  const { width, height } = tree.root.attrs
  images.set(result, { svg: result.svg, width, height })
  return result
}

export function serialize(tree: PreRender): string {
  const out: string[] = []
  for (const node of tree.prolog) render(node, "", false, out)
  render(tree.root, "", false, out, tree.rules)
  return out.join("\n") + "\n"
}

export function exportSVG(document: Document, options?: RenderOptions): string {
  return serialize(preRender(document, options))
}
