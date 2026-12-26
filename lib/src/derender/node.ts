import { SaxesParser } from "saxes"
import type { Document } from "../core/index.js"
import { read, operations } from "./read.js"

export { extract, replaceChildren, scopedStyle } from "./extract.js"
export { sanitize } from "./sanitize.js"
export { Imported, Raw } from "./decompile.js"
export const { include, decompile } = operations(parse)

type Range = { start: number; end: number; namespace?: string }

function parseXML(input: string, target?: string, range?: Range): Document {
  return read(input, (xml, reader) => {
    const parser = new SaxesParser({ xmlns: true })
    let depth = 0
    parser.on("opentag", (tag) => {
      const attrs = Object.fromEntries(Object.values(tag.attributes).map((a) => [a.name, a.value]))
      if (range && depth === 0 && attrs["xmlns:_"]) range.namespace = attrs["xmlns:_"]
      if (range && depth === 1 && tag.name === "g" && attrs.id && "#" + attrs.id === target) {
        if (range.start >= 0) throw new TypeError("Ambiguous SVG group.")
        range.start = xml.lastIndexOf("<", parser.position - 1) + input.length - xml.length
      }
      depth++
      reader.open(tag.name, attrs)
    })
    parser.on("closetag", () => {
      depth--
      if (range && depth === 1 && range.start >= 0 && range.end < 0)
        range.end = parser.position + input.length - xml.length
      reader.close()
    })
    parser.on("comment", reader.comment)
    parser.on("cdata", reader.cdata)
    parser.on("text", reader.text)
    parser.on("processinginstruction", () => {
      throw new TypeError("Unsupported processing instruction.")
    })
    parser.write(xml).close()
  })
}

export function parse(input: string): Document {
  return parseXML(input)
}

// Only the Node reader exposes exact XML offsets. Preserve the source text, including comments and whitespace.
export function preserve(source: string, sheet: string, target: string): string {
  function locate(xml: string): Range {
    const range: Range = { start: -1, end: -1 }
    parseXML(xml, target, range)
    if (range.start < 0 || range.end <= range.start) throw new TypeError("Expected a top-level SVG group.")
    return range
  }
  const from = locate(source)
  const to = locate(sheet)
  if (from.namespace && to.namespace && from.namespace !== to.namespace)
    throw new TypeError("Incompatible private SVG namespaces.")
  const result = sheet.slice(0, to.start) + source.slice(from.start, from.end) + sheet.slice(to.end)
  parse(result)
  return result
}
