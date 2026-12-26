import { cssText } from "../core/format.js"
import { element, preRender, type Document, type ElementNode, type VNode } from "../core/index.js"
import { absoluteSelector, declarations as lowerDeclarations, type StyleRules } from "../core/style.js"
import { imported, origins } from "../core/vnode.js"
import { attribute, tagName } from "../core/vocabulary.js"
import { cascade, declarations, indexSheet, property, stylesheet, type RefMap, type Sheet } from "./css.js"

const namespaces: Record<string, string> = {
  xmlns: "http://www.w3.org/2000/svg",
  "xmlns:xlink": "http://www.w3.org/1999/xlink",
  "xmlns:rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  "xmlns:dc": "http://purl.org/dc/elements/1.1/",
  "xmlns:cc": "http://creativecommons.org/ns#",
  "xmlns:inkscape": "http://www.inkscape.org/namespaces/inkscape",
  "xmlns:sodipodi": "http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd",
}
const descriptive = new Set([
  "rdf:RDF",
  "rdf:Description",
  "rdf:Bag",
  "rdf:Seq",
  "rdf:li",
  "cc:Work",
  "cc:Agent",
  "cc:license",
  "dc:title",
  "dc:description",
  "dc:creator",
  "dc:rights",
  "dc:date",
  "dc:format",
  "dc:language",
  "dc:type",
  "dc:subject",
  "dc:publisher",
])
const view = "sodipodi:namedview"
const page = "inkscape:page"
const extra = new Set(["style", "metadata", "linearGradient", "radialGradient", "stop", "pattern", "textPath"])
const name = /^[_\p{L}][\p{L}\p{N}\p{M}_.\u00B7-]*$/u

function content(tag: string, parent?: string): void {
  if (!parent) {
    if (tag !== "svg") throw new TypeError("Expected an SVG document.")
  } else if (tag === view || tag === page || parent === view || parent === page) {
    if (!((tag === view && parent === "svg") || (tag === page && parent === view)))
      throw new TypeError("Invalid editor page metadata.")
  } else if (parent === "metadata" || descriptive.has(parent)) {
    if (!descriptive.has(tag)) throw new TypeError("Unsupported metadata.")
  } else if (parent.endsWith("Gradient")) {
    if (!["stop", "title", "desc"].includes(tag)) throw new TypeError("Unsupported gradient child.")
  } else if (tag === "textPath") {
    if (parent !== "text") throw new TypeError("Unsupported SVG element <textPath>.")
  } else if (
    (!tagName(tag) && !extra.has(tag)) ||
    (tag === "metadata" && parent !== "svg") ||
    tag === "stop" ||
    (tag === "tspan"
      ? !["text", "tspan", "textPath"].includes(parent)
      : !["svg", "g", "defs", "mask", "symbol", "clipPath", "pattern"].includes(parent) &&
        !(parent !== "style" && ["desc", "title"].includes(tag)))
  )
    throw new TypeError(`Unsupported SVG element <${tag}>.`)
}

function check(tag: string, key: string, value: string, refs: Set<string>, bindings: Record<string, string>): void {
  const colon = key.indexOf(":")
  if (/^on/i.test(key.slice(colon + 1))) throw new TypeError("Event attributes are not permitted.")
  if (key === "xmlns" || key.startsWith("xmlns:")) {
    if (key === "xmlns:xml" && value === "http://www.w3.org/XML/1998/namespace") return
    if (
      (key !== "xmlns" && !/^xmlns:(?!xml$)[A-Za-z_][\w.-]*$/i.test(key)) ||
      !value ||
      /\s/.test(value) ||
      (Object.hasOwn(namespaces, key) && namespaces[key] !== value)
    )
      throw new TypeError(`Invalid namespace ${key}.`)
    return
  }
  if (colon >= 0) {
    const prefix = key.slice(0, colon)
    if (prefix !== "xml" && !bindings["xmlns:" + prefix]) throw new TypeError(`Unbound prefix ${prefix}.`)
    if (descriptive.has(tag) && ["rdf:about", "rdf:resource", "xml:lang"].includes(key)) return
    if (/^(?:_|sodipodi|inkscape):[A-Za-z_][\w-]*$/.test(key) && !/(?:href|src|url|base)$/i.test(key)) return
    if (!["xlink:href", "xml:space", "xml:lang"].includes(key)) throw new TypeError("Unsupported namespaced attribute.")
  }
  if (key === "id") {
    if (!name.test(value)) throw new TypeError("Invalid SVG ID.")
    return
  }
  if (tag === view || tag === page) {
    const allowed =
      tag === view ? ["pagecolor", "bordercolor", "borderopacity"] : ["x", "y", "width", "height", "margin", "bleed"]
    if (!allowed.includes(key) || !/^[#\w.,% +-]+$/.test(value)) throw new TypeError("Invalid editor page attribute.")
    return
  }
  if (key === "href" || key === "xlink:href") {
    if (
      !["use", "linearGradient", "radialGradient", "pattern", "textPath"].includes(tag) ||
      value[0] !== "#" ||
      !name.test(value.slice(1))
    )
      throw new TypeError("Expected a local SVG reference.")
    refs.add(value)
    return
  }
  if (
    key === "style" ||
    [
      "class",
      "role",
      "aria-label",
      "aria-labelledby",
      "aria-describedby",
      "aria-hidden",
      "xml:space",
      "xml:lang",
    ].includes(key)
  )
    return
  if ((tag === "style" && key === "type" && value === "text/css") || (tag === "svg" && key === "version")) return
  if (tag.endsWith("Gradient")) {
    if (key === "gradientTransform") return
    if (key === "gradientUnits") {
      if (["userSpaceOnUse", "objectBoundingBox"].includes(value)) return
      throw new TypeError("Invalid gradientUnits value.")
    }
    if (key === "spreadMethod") {
      if (["pad", "reflect", "repeat"].includes(value)) return
      throw new TypeError("Invalid spreadMethod value.")
    }
    const coordinates = tag === "linearGradient" ? ["x1", "y1", "x2", "y2"] : ["cx", "cy", "r", "fx", "fy", "fr"]
    if (coordinates.includes(key)) return
  }
  if (tag === "pattern") {
    if (key === "patternTransform" || key === "viewBox" || key === "preserveAspectRatio") return
    if (key === "patternUnits" || key === "patternContentUnits") {
      if (["userSpaceOnUse", "objectBoundingBox"].includes(value)) return
      throw new TypeError(`Invalid ${key} value.`)
    }
    if (["x", "y", "width", "height"].includes(key)) return
  }
  if (tag === "textPath") {
    if (key === "startOffset") return
    if (key === "method") {
      if (["align", "stretch"].includes(value)) return
      throw new TypeError("Invalid textPath method.")
    }
    if (key === "spacing") {
      if (["auto", "exact"].includes(value)) return
      throw new TypeError("Invalid textPath spacing.")
    }
    if (key === "side") {
      if (["left", "right"].includes(value)) return
      throw new TypeError("Invalid textPath side.")
    }
  }
  if (tag === "stop" && key === "offset") return
  if (tag === "clipPath" && key === "clipPathUnits") return
  if (key === "filter") {
    const dropShadow =
      /^drop-shadow\(-?(?:\d+(?:\.\d+)?|\.\d+)px -?(?:\d+(?:\.\d+)?|\.\d+)px (?:\d+(?:\.\d+)?|\.\d+)px rgba\((?:\d+(?:\.\d+)?|\.\d+),\s*(?:\d+(?:\.\d+)?|\.\d+),\s*(?:\d+(?:\.\d+)?|\.\d+),\s*(?:\d+(?:\.\d+)?|\.\d+)\)\)$/
    if (value === "none" || dropShadow.test(value)) return
    throw new TypeError("Unsupported filter value.")
  }
  const kind = tagName(tag) ? attribute(tag, key) : undefined
  if (
    kind &&
    kind !== "paint" &&
    key !== "filter" &&
    ![
      "mask",
      "clip-path",
      "display",
      "visibility",
      "fill-rule",
      "shape-rendering",
      "stroke-linecap",
      "stroke-linejoin",
      "font-family",
      "font-weight",
      "text-anchor",
      "overflow",
    ].includes(key)
  )
    return
  const localRefs: RefMap = new Map()
  property(key, value, localRefs)
  for (const ref of localRefs.keys()) refs.add(ref)
}

export const maxSize = 4194304

function lowerStyleNode(attrs: StyleRules): ElementNode {
  const lowered = Object.entries(attrs).map(([selector, block]) => {
    if (selector !== "*" && !absoluteSelector(selector)) throw new TypeError(`Unsupported selector ${selector}.`)
    return {
      selector,
      declarations: Object.freeze(lowerDeclarations(block, 100)),
    }
  })
  return element("style", { children: cssText(lowered) })
}

export function sanitize(document: Document): Document {
  const sheet: Sheet = []
  const resources: RefMap = new Map()
  let count = 0,
    work = 0,
    paths = 0,
    size = 0
  const nodes = "kind" in document ? [document] : document
  const root = nodes.at(-1)
  if (root?.kind !== "element" || root.tag !== "svg") throw new TypeError("Expected an SVG root.")
  const styles = new Map<VNode, ElementNode>()
  let styleSize = 0
  function collect(node: VNode, depth: number): void {
    if (node.kind === "style") {
      const style = lowerStyleNode(node.attrs)
      styles.set(node, style)
      collect(style, depth)
      return
    }
    if (++count > 50000 || depth > 96) throw new RangeError("SVG tree limit exceeded.")
    if (node.kind === "element") {
      if (node.tag === "style") {
        if (node.children.some((child) => child.kind !== "text" && child.kind !== "cdata"))
          throw new TypeError("Expected CSS text in style.")
        const cssContent = node.children
          .map((child) => (child.kind === "text" || child.kind === "cdata" ? child.text : ""))
          .join("")
        if ((styleSize += cssContent.length) > maxSize) throw new RangeError("SVG input limit exceeded.")
        stylesheet(cssContent, sheet, resources)
      }
      for (const child of node.children) collect(child, depth + 1)
    }
  }
  collect(root, 1)
  sheet.sort((a, b) => a.rank - b.rank)
  const indexed = indexSheet(sheet)
  const stack: ElementNode[] = []
  function visit(node: ElementNode, scope: Record<string, string>, preserve: boolean): ElementNode {
    const { tag } = node
    content(tag, stack.at(-1)?.tag)
    const attrs: Record<string, string> = {}
    const bindings = { ...scope }
    if (!stack.length && node.attrs.xmlns === undefined) attrs.xmlns = namespaces.xmlns ?? ""
    const refs = new Set<string>()
    for (const [key, value] of Object.entries(node.attrs)) {
      if (typeof value !== "string") throw new TypeError("Expected a string attribute.")
      size += key.length + value.length
      if ((key === "class" || key === "id") && value.length > 4096) throw new RangeError("SVG name limit exceeded.")
      if (key.startsWith("xmlns:")) bindings[key] = value
    }
    if ((tag === view || tag === page || descriptive.has(tag)) && !bindings["xmlns:" + tag.split(":")[0]])
      throw new TypeError("Unbound metadata prefix.")
    for (const [key, value] of Object.entries(node.attrs)) {
      if (typeof value !== "string") throw new TypeError("Expected a string attribute.")
      check(tag, key, value, refs, bindings)
      if (key === "d" && (paths += value.length) > 1000000) throw new RangeError("SVG path work limit exceeded.")
      attrs[key] = value
    }
    stack.push(node)
    if ((work += sheet.length * stack.length) > 2000000 || size > maxSize)
      throw new RangeError("SVG work limit exceeded.")
    const inlineRefs: RefMap = new Map()
    const css = cascade(stack, sheet, declarations(attrs.style ?? "", inlineRefs), indexed)
    for (const ref of inlineRefs.keys()) refs.add(ref)
    for (const value of Object.values(css)) if (value.startsWith("url(#")) refs.add(value.slice(4, -1))
    const children: VNode[] = []
    const mixed =
      preserve ||
      attrs["xml:space"] === "preserve" ||
      ["text", "tspan", "title", "desc", "style"].includes(tag) ||
      node.children.some((child) => child.kind === "cdata" || (child.kind === "text" && child.text.trim()))
    for (const original of node.children) {
      const child = styles.get(original) ?? original
      if (child.kind === "element") children.push(visit(child, bindings, preserve || attrs["xml:space"] === "preserve"))
      else if (!("text" in child) || child.kind === "xml-decl") throw new TypeError("Unexpected SVG content.")
      else if (mixed || child.kind !== "text" || child.text.trim()) {
        if ((size += child.text.length) > maxSize) throw new RangeError("SVG input limit exceeded.")
        children.push(Object.freeze({ kind: child.kind, text: child.text }))
      }
    }
    stack.pop()
    const result = Object.freeze({
      kind: "element" as const,
      tag,
      attrs: Object.freeze(attrs),
      children: Object.freeze(children),
    })
    const origin = origins.get(node)
    if (origin) origins.set(result, origin)
    imported.set(result, { css, references: Array.from(refs) })
    return result
  }
  const prolog = nodes.slice(0, -1).map((node) => {
    if (node.kind !== "comment" && node.kind !== "xml-decl") throw new TypeError("Invalid prolog.")
    if ((size += node.text.length) > maxSize) throw new RangeError("SVG input limit exceeded.")
    return Object.freeze({ kind: node.kind, text: node.text })
  })
  const result = Object.freeze([...prolog, visit(root, {}, false)])
  const tree = preRender(result)
  for (const [ref, kinds] of resources) {
    const target = tree.ids.get(ref.slice(1))
    if (!target) throw new TypeError(`Unresolved reference ${ref}.`)
    if (kinds.has("paint") && !["radialGradient", "linearGradient", "pattern"].includes(target.tag))
      throw new TypeError("Expected a paint server.")
    if (kinds.has("mask") && target.tag !== "mask") throw new TypeError("Expected a mask.")
    if (kinds.has("clip") && target.tag !== "clipPath") throw new TypeError("Expected a clipPath.")
  }
  return result
}
