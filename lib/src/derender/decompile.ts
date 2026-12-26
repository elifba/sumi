import { Fragment, element, type Child, type Document, type ElementNode, type VNode } from "../core/index.js"
import { attributeOrder } from "../core/format.js"
import { extract, references } from "./extract.js"
import { sanitize } from "./sanitize.js"

type Props = Record<string, unknown> & { children?: Child }
function tag(name: string) {
  return (props: Props): ElementNode => element(name, props)
}

export const Raw = Object.assign(
  {
    svg: tag("svg"),
    g: tag("g"),
    defs: tag("defs"),
    symbol: tag("symbol"),
    use: tag("use"),
    title: tag("title"),
    desc: tag("desc"),
    metadata: tag("metadata"),
    style: tag("style"),
    mask: tag("mask"),
    clipPath: tag("clipPath"),
    linearGradient: tag("linearGradient"),
    radialGradient: tag("radialGradient"),
    pattern: tag("pattern"),
    stop: tag("stop"),
    text: tag("text"),
    textPath: tag("textPath"),
    tspan: tag("tspan"),
    line: tag("line"),
    path: tag("path"),
    rect: tag("rect"),
    circle: tag("circle"),
    ellipse: tag("ellipse"),
    polygon: tag("polygon"),
    polyline: tag("polyline"),
  },
  {
    element({ name, ...props }: Props & { name: string }): ElementNode {
      return element(name, props)
    },
  },
)

export function Imported({ children }: { children: Child }): Document {
  return sanitize(Fragment({ children }))
}

export type Options = { target?: string; keep?: "ids" }
const automatic = /^(?:path|rect|circle|ellipse|line|polygon|polyline|g|use|text|tspan)\d+$/
function reachable(nodes: readonly VNode[], ids: Set<string>): void {
  for (const node of nodes) {
    if (node.kind !== "element") continue
    for (const id of references(node)) ids.add(id)
    if (node.tag === "style") {
      const css = node.children.map((child) => ("text" in child ? child.text : "")).join("")
      for (const match of css.matchAll(/#[\w-]+/g)) ids.add(match[0].slice(1))
    }
    reachable(node.children, ids)
  }
}

function literal(text: string): string {
  const quoted = JSON.stringify(text).replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029")
  if (text.split('"').length <= text.split("'").length) return quoted
  return "'" + quoted.slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'") + "'"
}

function fits(line: string): boolean {
  return [...line].length <= 120
}
function expression(indent: string, key: string, value: string): string {
  const start = indent + (key ? key + "=" : "") + "{",
    content = literal(value)
  const inline = start + content + "}"
  return fits(inline) ? inline : start + "\n" + indent + "  " + content + "\n" + indent + "}"
}

export function source(input: Document, { target, keep }: Options = {}): string {
  const drawing = target === undefined ? input : extract(input, target)
  const nodes = "kind" in drawing ? [drawing] : drawing
  const ids = new Set<string>()
  if (target) ids.add(target.slice(1))
  if (!keep) reachable(nodes, ids)
  const core = new Set<string>(),
    imports = new Set(["Imported", "Raw"])
  const lines = ["export default (", "  <Imported>"]
  function emit(node: VNode, indent: string): void {
    if (node.kind !== "element" && !("text" in node)) throw new TypeError("Expected imported SVG content.")
    if (node.kind === "text") {
      // A one-space literal alone is folded into JSX indentation by formatters.
      lines.push(node.text === " " ? indent + '{[" "]}' : expression(indent, "", node.text))
      return
    }
    let name: string
    const attrs = new Map<string, string>()
    let children: readonly VNode[] = []
    if (node.kind === "element") {
      if (node.tag !== "element" && Object.hasOwn(Raw, node.tag)) name = "Raw." + node.tag
      else {
        name = "Raw.element"
        attrs.set("name", node.tag)
      }
      for (const key of attributeOrder(node.attrs, true)) {
        const value = String(node.attrs[key])
        if (key === "id" && !keep && automatic.test(value) && !ids.has(value)) continue
        if (!/^[A-Za-z_][\w-]*(?::[A-Za-z_][\w-]*)?$/.test(key)) throw new TypeError("Unsupported JSX attribute name.")
        attrs.set(key, value)
      }
      children = node.children
    } else if (node.kind === "xml-decl") {
      name = "XMLDecl"
      core.add(name)
      for (const match of node.text.matchAll(/(encoding|standalone)="([^"]+)"/g))
        if (match[1] && match[2]) attrs.set(match[1], match[2])
    } else {
      name = node.kind === "comment" ? "Comment" : "CDATA"
      core.add(name)
      children = [{ kind: "text", text: node.text }]
    }
    const only = children.length === 1 ? children[0] : undefined
    if (only?.kind === "text" && only.text === " ") {
      attrs.set("children", only.text)
      children = []
    }
    const start = indent + "<" + name
    const end = children.length ? ">" : " />"
    const parts = Array.from(attrs, ([key, value]) => key + "={" + literal(value) + "}")
    let opening = [start, ...parts].join(" ") + end
    const nested = indent + "  "
    if (!fits(opening) && parts.length) {
      lines.push(start)
      for (const [key, value] of attrs) lines.push(expression(nested, key, value))
      opening = indent + end.trimStart()
    }
    if (!children.length) {
      lines.push(opening)
      return
    }
    const closing = "</" + name + ">"
    if (only?.kind === "text" && opening !== indent + ">") {
      const short = opening + "{" + literal(only.text) + "}" + closing
      if (fits(short)) {
        lines.push(short)
        return
      }
    }
    lines.push(opening)
    for (const child of children) emit(child, nested)
    lines.push(indent + closing)
  }
  for (const node of nodes) emit(node, "    ")
  lines.push("  </Imported>", ")", "")
  const headers = [`import { ${[...imports].join(", ")} } from "@elifba/sumi/derender"`]
  if (core.size) headers.unshift(`import { ${[...core].toSorted().join(", ")} } from "@elifba/sumi/core"`)
  return [...headers, "", ...lines].join("\n")
}
