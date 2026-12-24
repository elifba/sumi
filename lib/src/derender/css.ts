import type { ElementNode } from "../core/index.js"
import { styleProperties } from "../core/vocabulary.js"
import { paint } from "../core/style.js"

type Block = { values: Record<string, string>; important: Record<string, string> }
export type Sheet = { selector: string[]; rank: number; block: Block }[]
const identifier = /^[-_a-zA-Z][\w-]*$/

export type RefKind = "paint" | "mask" | "clip"
export type RefMap = Map<string, Set<RefKind>>

function record(refs: RefMap, ref: string, kind: RefKind): void {
  let kinds = refs.get(ref)
  if (!kinds) refs.set(ref, (kinds = new Set()))
  kinds.add(kind)
}

export function property(key: string, value: string, refs: RefMap): void {
  if (!styleProperties.has(key)) throw new TypeError(`Unsupported CSS property ${key}.`)
  if (["mask", "clip-path", "fill", "stroke"].includes(key) && /^url\(#[\w.-]+\)$/.test(value)) {
    const kind: RefKind = key === "mask" ? "mask" : key === "clip-path" ? "clip" : "paint"
    record(refs, value.slice(4, -1), kind)
    return
  }
  if (["fill", "stroke", "color", "stop-color"].includes(key)) paint(value)
  else if (
    !/^[\w.,% +#-]+$/.test(value) &&
    !((key === "font-family" || key === "-inkscape-font-specification") && /^(?:"[\w, -]+"|'[\w, -]+')$/.test(value))
  )
    throw new TypeError(`Unsupported CSS value for ${key}.`)
}

export function declarations(text: string, refs: RefMap): Block {
  const values: Record<string, string> = {},
    important: Record<string, string> = {}
  for (const entry of text.split(";")) {
    if (!entry.trim()) continue
    const colon = entry.indexOf(":")
    const name = entry.slice(0, colon).trim().toLowerCase()
    const raw = entry.slice(colon + 1).trim()
    if (colon < 1 || !identifier.test(name)) throw new TypeError("Invalid CSS declaration.")
    const value = raw.replace(/!\s*important$/i, "").trimEnd()
    property(name, value, refs)
    ;(value === raw ? values : important)[name] = value
  }
  return { values, important }
}

export function stylesheet(text: string, sheet: Sheet, refs: RefMap): void {
  const rule = /([^{}]+)\{([^{}]*)\}/gy
  let index = 0
  while (index < text.length) {
    const match = rule.exec(text)
    if (!match?.[1]) {
      if (!text.slice(index).trim()) break
      throw new TypeError("Unsupported SVG stylesheet.")
    }
    const block = declarations(match[2] ?? "", refs)
    for (const entry of match[1].split(",")) {
      const selector = entry.trim().split(/\s+/)
      if (sheet.length >= 512 || selector.length > 12) throw new RangeError("CSS work limit exceeded.")
      let rank = 0
      for (const token of selector) {
        if (token.startsWith(".")) {
          const classes = token.slice(1).split(".")
          if (classes.length > 12 || !classes.every((part) => identifier.test(part)))
            throw new TypeError("Unsupported CSS selector.")
          rank += 16 * classes.length
        } else if (token.startsWith("#") && identifier.test(token.slice(1))) rank += 4096
        else if (identifier.test(token)) rank++
        else if (token !== "*") throw new TypeError("Unsupported CSS selector.")
      }
      sheet.push({ selector, rank, block })
    }
    index = rule.lastIndex
  }
}

function matches(node: ElementNode, token: string): boolean {
  if (token.startsWith("#")) return node.attrs.id === token.slice(1)
  if (token.startsWith(".")) {
    const classes = String(node.attrs.class ?? "").split(/\s+/)
    return token
      .slice(1)
      .split(".")
      .every((part) => classes.includes(part))
  }
  return token === "*" || node.tag === token
}

export function cascade(path: ElementNode[], sheet: Sheet, inline: Block): Record<string, string> {
  const values = {},
    important = {}
  for (const { selector, block } of sheet) {
    let i = path.length - 1,
      j = selector.length - 1
    while (j >= 0) {
      const token = selector[j],
        node = path[i]
      if (!node || !token) break
      if (matches(node, token)) j--
      else if (j === selector.length - 1) break
      i--
    }
    if (j >= 0) continue
    Object.assign(values, block.values)
    Object.assign(important, block.important)
  }
  return Object.assign(values, inline.values, important, inline.important)
}
