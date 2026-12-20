import type { RenderOptions } from "./extension.js"
import { preRender, type Occurrence, type PreRender } from "./normalize.js"
import type { Document } from "./vnode.js"

function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\r", "&#13;")
}

function qualified(key: string): string {
  return key.includes(":") ? key.replace(":", "\0") : "\0" + key
}
export function attributeOrder(attrs: Readonly<Record<string, unknown>>, imported: boolean): string[] {
  const keys = Object.keys(attrs)
  const namespaces: string[] = []
  const rest: string[] = []
  for (const key of keys) {
    if (key.startsWith("xmlns:")) namespaces.push(key)
    else if (key !== "xmlns" && key !== "id" && key !== "href" && key !== "xlink:href" && key !== "class")
      rest.push(key)
  }
  if (imported)
    rest.sort((a, b) => {
      return qualified(a) < qualified(b) ? -1 : qualified(a) > qualified(b) ? 1 : 0
    })
  if (rest.length === keys.length) return rest
  const priority = namespaces.sort()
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

function render(
  node: Occurrence["children"][number],
  indent: string,
  preserve: boolean,
  rules: PreRender["rules"],
): string {
  if (node.kind === "text") return indent + escape(node.text)
  if (node.kind === "comment") return indent + "<!--" + node.text + "-->"
  if (node.kind === "cdata") return indent + "<![CDATA[" + node.text + "]]>"
  if (node.kind === "xml-decl") return "<?xml " + node.text + "?>"
  if (node.kind !== "element") throw new TypeError("Invalid node.")
  const { tag, attrs, children } = node
  const start = indent + "<" + tag
  const end = children.length || rules.length ? ">" : "/>"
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
  let body = children
  if (!indent && !preserve && tag === "svg" && node.meta.origin === "authored") {
    body = [...children]
    for (const name of ["title", "desc", "metadata", "defs"]) {
      for (const child of children) {
        if (child.kind === "element" && child.tag === name) {
          lines.push(render(child, prefix, inline, []))
          body.splice(body.indexOf(child), 1)
        }
      }
    }
    if (rules.length) lines.push("  <style>", escape(cssText(rules)), "  </style>")
  }
  for (const child of body) lines.push(render(child, prefix, inline, []))
  return [open, ...lines, (inline ? "" : indent) + "</" + tag + ">"].join(inline ? "" : "\n")
}

export function renderSVG(document: Document, options?: RenderOptions): PreRender & { svg: string } {
  const tree = preRender(document, options)
  const lines = tree.prolog.map((node) => render(node, "", false, []))
  lines.push(render(tree.root, "", false, tree.rules))
  return { ...tree, svg: lines.join("\n") + "\n" }
}

export function exportSVG(document: Document, options?: RenderOptions): string {
  return renderSVG(document, options).svg
}
