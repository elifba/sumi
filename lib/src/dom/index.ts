import { content, serialize } from "#format"
import {
  preRender,
  type Document,
  type NodeMeta,
  type Occurrence,
  type PreRender,
  type RenderOptions,
} from "@roktas/sumi/core"

export { enrichWithDOM } from "./measure.js"

export type Mount = Readonly<{
  root: SVGSVGElement
  meta: WeakMap<SVGElement, NodeMeta>
  tree: PreRender
  extensions?: NonNullable<RenderOptions["extensions"]>
}>

const mounted = new WeakMap<HTMLElement, SVGSVGElement>()

export function mountVNode(input: Document, host: HTMLElement, options?: RenderOptions): Mount {
  const tree = preRender(input, options)
  const document = host.ownerDocument
  const view = document.defaultView
  if (!view) throw new TypeError("Expected a browser document.")
  const meta = new WeakMap<SVGElement, NodeMeta>()
  const root = build(tree.root, document, meta, tree.rules) ?? parse(tree, view, meta)
  if (!(root instanceof view.SVGSVGElement)) throw new TypeError("Expected an SVG root.")
  const previous = mounted.get(host)
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" })
  if (previous?.parentNode === shadow) previous.replaceWith(root)
  else shadow.append(root)
  mounted.set(host, root)
  return { root, meta, tree, ...(options?.extensions && { extensions: options.extensions }) }
}

const svgNS = "http://www.w3.org/2000/svg"

// Leave imported XML, namespace resolution and CDATA to the XML parser.
function build(
  node: Occurrence,
  document: globalThis.Document,
  meta: Mount["meta"],
  rules?: PreRender["rules"],
): SVGElement | undefined {
  if (node.meta.origin !== "authored" || node.tag.includes(":")) return
  const element = document.createElementNS(svgNS, node.tag)
  for (const name in node.attrs) {
    if (!Object.hasOwn(node.attrs, name)) continue
    const value = node.attrs[name]
    if (value === undefined) continue
    if (name === "xmlns" && value === svgNS) element.setAttributeNS("http://www.w3.org/2000/xmlns/", name, value)
    else if (name === "xmlns" || name.includes(":")) return
    else element.setAttribute(name, value)
  }
  meta.set(element, node.meta)
  for (const child of content(node, rules)) {
    if (child.kind === "text") element.appendChild(document.createTextNode(child.text))
    else if (child.kind === "comment") element.appendChild(document.createComment(child.text))
    else if (child.kind === "style") {
      const style = document.createElementNS(svgNS, "style")
      style.textContent = "\n" + child.text + "\n  "
      element.appendChild(style)
    } else if (child.kind === "element") {
      const item = build(child, document, meta)
      if (!item) return
      element.appendChild(item)
    } else return
  }
  return element
}

function parse(tree: PreRender, view: Window & typeof globalThis, meta: Mount["meta"]) {
  const source = serialize(tree).replace(/^<\?xml .*?\?>/, "")
  const xml = new view.DOMParser().parseFromString(
    '<svg xmlns="http://www.w3.org/2000/svg">' + source + "</svg>",
    "image/svg+xml",
  )
  const svg = xml.documentElement.firstElementChild
  if (!svg || xml.querySelector("parsererror")) throw new TypeError("Invalid SVG document.")
  const root = view.document.adoptNode(svg)
  const { SVGElement } = view
  function bind(node: Occurrence, element: Element): void {
    if (element instanceof SVGElement) meta.set(element, node.meta)
    let item = element.firstElementChild
    for (const child of content(node, node === tree.root ? tree.rules : undefined)) {
      if (child.kind !== "element" && child.kind !== "style") continue
      if (!item) throw new TypeError("Missing SVG element.")
      if (child.kind === "element") bind(child, item)
      item = item.nextElementSibling
    }
  }
  bind(tree.root, root)
  return root
}
