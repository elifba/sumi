import type { ElementNode } from "../core/index.js"
import { styleProperties } from "../core/vocabulary.js"
import { paint } from "../core/style.js"

type Block = { values: Record<string, string>; important: Record<string, string> }
export type Sheet = { selector: string[]; rank: number; block: Block }[]
const identifier = /^[-_a-zA-Z][\w-]*$/
const ncName = /^[_\p{L}][\p{L}\p{N}\p{M}_.\u00B7-]*$/u
const escapedId = /^(?:[_\p{L}]|\\.)(?:[\p{L}\p{N}\p{M}_.\u00B7-]|\\.)*$/u
const urlRef = /^url\(#([_\p{L}][\p{L}\p{N}\p{M}_.\u00B7-]*)\)$/u

function unescapeId(raw: string): string {
  return raw.replace(/\\(.)/g, "$1")
}

export type RefKind = "paint" | "mask" | "clip"
export type RefMap = Map<string, Set<RefKind>>

function record(refs: RefMap, ref: string, kind: RefKind): void {
  let kinds = refs.get(ref)
  if (!kinds) refs.set(ref, (kinds = new Set()))
  kinds.add(kind)
}

export function property(key: string, value: string, refs: RefMap): void {
  if (!styleProperties.has(key)) throw new TypeError(`Unsupported CSS property ${key}.`)
  if (["mask", "clip-path", "fill", "stroke"].includes(key)) {
    const match = urlRef.exec(value)
    if (match?.[1]) {
      const kind: RefKind = key === "mask" ? "mask" : key === "clip-path" ? "clip" : "paint"
      record(refs, "#" + match[1], kind)
      return
    }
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
        } else if (token.startsWith("#")) {
          const id = unescapeId(token.slice(1))
          if (!escapedId.test(token.slice(1)) || !ncName.test(id)) throw new TypeError("Unsupported CSS selector.")
          rank += 4096
        } else if (identifier.test(token)) rank++
        else if (token !== "*") throw new TypeError("Unsupported CSS selector.")
      }
      sheet.push({ selector, rank, block })
    }
    index = rule.lastIndex
  }
}

export type SheetIndex = {
  byId: Map<string, Sheet>
  byClass: Map<string, Sheet>
  byTag: Map<string, Sheet>
  universal: Sheet
}

export function indexSheet(sheet: Sheet): SheetIndex {
  const byId = new Map<string, Sheet>()
  const byClass = new Map<string, Sheet>()
  const byTag = new Map<string, Sheet>()
  const universal: Sheet = []
  function add(map: Map<string, Sheet>, key: string, rule: Sheet[number]) {
    let bucket = map.get(key)
    if (!bucket) map.set(key, (bucket = []))
    bucket.push(rule)
  }
  for (const rule of sheet) {
    const last = rule.selector.at(-1)
    if (!last || last === "*") universal.push(rule)
    else if (last.startsWith("#")) add(byId, unescapeId(last.slice(1)), rule)
    else if (last.startsWith(".")) {
      const first = last.slice(1).split(".")[0]
      if (first) add(byClass, first, rule)
      else universal.push(rule)
    } else add(byTag, last, rule)
  }
  return { byId, byClass, byTag, universal }
}

const classCache = new WeakMap<ElementNode, readonly string[]>()
function classesOf(node: ElementNode): readonly string[] {
  let cached = classCache.get(node)
  if (!cached) {
    const raw = node.attrs.class
    cached = typeof raw === "string" && raw ? raw.trim().split(/\s+/) : []
    classCache.set(node, cached)
  }
  return cached
}

function matches(node: ElementNode, token: string): boolean {
  if (token.startsWith("#")) return node.attrs.id === unescapeId(token.slice(1))
  if (token.startsWith(".")) {
    const classes = classesOf(node)
    if (!classes.length) return false
    return token
      .slice(1)
      .split(".")
      .every((part) => classes.includes(part))
  }
  return token === "*" || node.tag === token
}

export function cascade(
  path: ElementNode[],
  sheet: Sheet,
  inline: Block,
  indexed?: SheetIndex,
): Record<string, string> {
  const leaf = path.at(-1)
  let candidates: Sheet
  if (indexed && leaf) {
    const found: Sheet = [...indexed.universal]
    const tagBucket = indexed.byTag.get(leaf.tag)
    if (tagBucket) found.push(...tagBucket)
    const id = typeof leaf.attrs.id === "string" ? leaf.attrs.id : undefined
    if (id) {
      const idBucket = indexed.byId.get(id)
      if (idBucket) found.push(...idBucket)
    }
    if (indexed.byClass.size) {
      const seen = new Set<string>()
      for (const cls of classesOf(leaf)) {
        if (seen.has(cls)) continue
        seen.add(cls)
        const clsBucket = indexed.byClass.get(cls)
        if (clsBucket) found.push(...clsBucket)
      }
    }
    candidates = found.length > 1 ? found.toSorted((a, b) => a.rank - b.rank) : found
  } else candidates = sheet
  const values = {},
    important = {}
  for (const { selector, block } of candidates) {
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
