import type { Document } from "../core/index.js"
import { read, operations } from "./read.js"

export { extract, replaceChildren, scopedStyle } from "./extract.js"
export { sanitize } from "./sanitize.js"
export { Imported, Raw } from "./decompile.js"
export const { include, decompile } = operations(parse)

type XMLNode = {
  nodeType: number
  nodeName: string
  nodeValue: string | null
  attributes: ArrayLike<{ name: string; value: string }>
  childNodes: ArrayLike<XMLNode>
}
declare const DOMParser: new () => { parseFromString: (source: string, type: "application/xml") => XMLNode }

export function parse(input: string): Document {
  return read(input, (xml, reader) => {
    function visit(node: XMLNode): void {
      const text = node.nodeValue ?? ""
      switch (node.nodeType) {
        case 1:
          if (node.nodeName === "parsererror" || node.nodeName.endsWith(":parsererror"))
            throw new TypeError("Invalid XML document.")
          reader.open(node.nodeName, Object.fromEntries(Array.from(node.attributes, (a) => [a.name, a.value])))
          for (const child of Array.from(node.childNodes)) visit(child)
          reader.close()
          break
        case 3:
          reader.text(text)
          break
        case 4:
          reader.cdata(text)
          break
        case 8:
          reader.comment(text)
          break
        default:
          throw new TypeError("Unsupported XML node.")
      }
    }
    const document = new DOMParser().parseFromString(xml, "application/xml")
    for (const node of Array.from(document.childNodes)) visit(node)
  })
}
