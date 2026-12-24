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
  if (imported)
    rest.sort((a, b) => {
      return qualified(a) < qualified(b) ? -1 : qualified(a) > qualified(b) ? 1 : 0
    })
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
  if (!rules || root.meta.origin !== "authored") return root.children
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
  rules?: PreRender["rules"],
): string {
  if (node.kind === "text") return indent + escape(node.text)
  if (node.kind === "comment") return indent + "<!--" + node.text + "-->"
  if (node.kind === "cdata") return indent + "<![CDATA[" + node.text + "]]>"
  if (node.kind === "xml-decl") return "<?xml " + node.text + "?>"
  if (node.kind !== "element") throw new TypeError("Invalid node.")
  const { tag, attrs, children } = node
  const start = indent + "<" + tag
  const end = children.length || rules?.length ? ">" : "/>"
  const parts = attributes(node)
  let open = start + (parts.length ? " " + parts.join(" ") : "") + end
  if (parts.length && open.length > 120 && /^.{121}/su.test(open))
    open = [start, ...parts.map((s) => indent + "  " + s), indent + end].join("\n")
  if (end === "/>") return open
  const inline =
    preserve ||
    attrs["xml:space"] === "preserve" ||
    tag === "text" ||
    tag === "tspan" ||
    children.some((child) => child.kind === "text" || child.kind === "cdata")
  const lines: string[] = []
  const prefix = inline ? "" : indent + "  "
  for (const child of content(node, rules)) {
    if (child.kind === "style") lines.push("  <style>", escape(child.text), "  </style>")
    else lines.push(render(child, prefix, inline))
  }
  return [open, ...lines, (inline ? "" : indent) + "</" + tag + ">"].join(inline ? "" : "\n")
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
  const lines = tree.prolog.map((node) => render(node, "", false))
  lines.push(render(tree.root, "", false, tree.rules))
  return lines.join("\n") + "\n"
}

export function exportSVG(document: Document, options?: RenderOptions): string {
  return serialize(preRender(document, options))
}
