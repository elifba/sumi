import { CDATA, Comment, XMLDecl, type Document, type VNode } from "../core/index.js"
import { fragment } from "./extract.js"
import { source, type Options } from "./source.js"
import { origins } from "../core/vnode.js"
import type { ElementNode, RenderedSVG } from "../core/index.js"
import { maxSize, sanitize } from "./sanitize.js"

type Parent = { tag: string; attrs: Record<string, string>; children: VNode[] }
export type Reader = {
  open: (tag: string, attrs: Record<string, string>) => void
  close: () => void
  text: (text: string) => void
  comment: (text: string) => void
  cdata: (text: string) => void
}

export function operations(evaluate: (input: string) => Document) {
  function include(input: string | RenderedSVG, options?: Parameters<typeof fragment>[1]): ElementNode {
    const resource = typeof options === "object" ? options.resource : undefined
    const xml = typeof input === "string" ? input : input.svg
    const document = evaluate(xml)
    if (resource !== undefined || typeof input !== "string") {
      if (resource !== undefined && (typeof resource !== "string" || !resource.trim()))
        throw new TypeError("Expected a resource name.")
      const note = (node: VNode) => {
        if (node.kind !== "element") return
        const original =
          typeof input !== "string" && typeof node.attrs.id === "string"
            ? input.ids.get(node.attrs.id)?.original
            : undefined
        const hint = original && origins.get(original)
        const doc = original?.attrs["_:doc"] ?? original?.attrs.doc ?? hint?.doc
        const path = hint?.resource ?? resource
        if (path || typeof doc === "string")
          origins.set(node, { ...(path && { resource: path }), ...(typeof doc === "string" && { doc }) })
        for (const child of node.children) note(child)
      }
      if ("kind" in document) note(document)
      else document.forEach(note)
    }
    return fragment(document, options)
  }
  function decompile(input: string | Document, options?: Options): string {
    return source(typeof input === "string" ? evaluate(input) : sanitize(input), options)
  }
  return { include, decompile }
}

export function read(input: string, parse: (xml: string, reader: Reader) => void): Document {
  if (typeof input !== "string" || input.length > maxSize) throw new RangeError("SVG input limit exceeded.")
  const xml = input.replace(/^\uFEFF/, "")
  if (xml.includes("<!DOCTYPE")) {
    // A DTD can only precede the root. Skip comments and processing instructions before invoking either XML parser.
    const prolog = /^\s*(?:(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->)\s*)*/.exec(xml)
    if (xml.startsWith("<!DOCTYPE", prolog?.[0].length)) throw new TypeError("An SVG cannot contain a DTD.")
  }
  const stack: Parent[] = [],
    document: VNode[] = []
  if (xml.startsWith("<?xml")) {
    const match =
      /^<\?xml\s+version\s*=\s*(["'])1\.0\1(?:\s+encoding\s*=\s*(["'])([Uu][Tt][Ff]-8)\2)?(?:\s+standalone\s*=\s*(["'])(yes|no)\4)?\s*\?>/.exec(
        xml,
      )
    if (!match) throw new TypeError("Expected an XML 1.0 UTF-8 declaration.")
    const standalone = match[5]
    document.push(
      XMLDecl({
        ...(match[3] && { encoding: "UTF-8" }),
        ...((standalone === "yes" || standalone === "no") && { standalone }),
      }),
    )
  }
  let count = 0
  function append(node: VNode): void {
    if (++count > 50000) throw new RangeError("SVG node limit exceeded.")
    const parent = stack.at(-1)
    if (parent) parent.children.push(node)
    else if (document.at(-1)?.kind === "element") throw new TypeError("Unexpected content after the SVG root.")
    else document.push(node)
  }
  parse(xml, {
    open(tag, attrs) {
      if (stack.length >= 96) throw new RangeError("SVG depth limit exceeded.")
      stack.push({ tag, attrs, children: [] })
    },
    close() {
      const node = stack.pop()
      if (!node) throw new TypeError("Unexpected closing element.")
      append({ kind: "element", ...node })
    },
    text(text) {
      if (stack.length || text.trim()) append({ kind: "text", text })
    },
    cdata(text) {
      append(CDATA({ children: text }))
    },
    comment(text) {
      append(Comment({ children: text }))
    },
  })
  return sanitize(document)
}
