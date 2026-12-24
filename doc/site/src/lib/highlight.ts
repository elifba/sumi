import { classHighlighter, highlightTree } from "@lezer/highlight"
import { parser as javascript } from "@lezer/javascript"
export { parser as xml } from "@lezer/xml"

export type Token = { text: string; style: string }

export const json = javascript.configure({ top: "SingleExpression" })
const tsx = javascript.configure({ dialect: "ts jsx" })

export function highlight(source: string, parser = tsx): Token[] {
  const tokens: Token[] = []
  let offset = 0
  highlightTree(parser.parse(source), classHighlighter, (from, to, style) => {
    if (offset < from) tokens.push({ text: source.slice(offset, from), style: "" })
    tokens.push({ text: source.slice(from, to), style })
    offset = to
  })
  if (offset < source.length) tokens.push({ text: source.slice(offset), style: "" })
  return tokens
}
