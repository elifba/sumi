import { definitionParents } from "../core/normalize.js"
import { origins } from "../core/vnode.js"
import type { NodeMeta, Occurrence, PreRender } from "../core/index.js"
import type { Placement } from "./snapshot.js"

export type Doc = Readonly<{
  text: string
  definitions: readonly Readonly<{ name: string; text: string }>[]
}>

export type ScopedDoc = Doc &
  Pick<NodeMeta, "origin" | "stableKey" | "source"> & {
    readonly tag: string
    readonly via?: string
    readonly resource?: string
  }

export function parseDoc(text: string): Doc {
  if (typeof text !== "string") throw new TypeError("Expected plain text for doc.")
  const definitions = []
  for (const line of text.split(/\r\n?|\n/)) {
    const match = /^@define\s+(\S+)\s+(.+)$/.exec(line.trim())
    if (match?.[1] && match[2]) definitions.push({ name: match[1], text: match[2] })
  }
  return { text, definitions }
}

// Definitions can live under non-rendered parents. Index the source tree separately from the placement tree.
export function documents(tree: PreRender, placements: readonly Placement[]) {
  const parents = new Map<Occurrence, Occurrence>()
  const sources = new Map<string, Occurrence>()
  function visit(node: Occurrence) {
    sources.set(node.meta.stableKey, node)
    for (const child of node.children) {
      if (child.kind !== "element") continue
      parents.set(child, node)
      visit(child)
    }
  }
  visit(tree.root)
  const instances = new Map(placements.map((p) => [p.record.stableKey, p]))
  return (key?: string): ScopedDoc[] => {
    const result: ScopedDoc[] = []
    const seen = new Set<Occurrence>()
    function add(node: Occurrence, via?: string) {
      if (seen.has(node)) return
      seen.add(node)
      const { stableKey, origin, source } = node.meta
      const hint = origin === "derendered" ? origins.get(node.original) : undefined
      const text = node.original.attrs[origin === "derendered" ? "_:doc" : "doc"] ?? hint?.doc
      if (typeof text !== "string" || !text.trim()) return
      const resource = hint?.resource
      result.push({
        ...parseDoc(text),
        ...(resource && { resource }),
        stableKey,
        origin,
        tag: node.tag,
        ...(source && { source }),
        ...(via && { via }),
      })
    }
    if (key === undefined) {
      for (const node of sources.values()) add(node)
      return result
    }
    function chain(node: Occurrence, via?: string) {
      const parent = definitionParents.get(node) ?? parents.get(node)
      if (parent && !seen.has(parent)) chain(parent, via)
      add(node, via)
    }
    const placement = instances.get(key)
    const selected = placement?.node ?? sources.get(key)
    if (!selected) throw new RangeError(`Unknown documentation target: ${key}`)
    let target: Occurrence = selected
    const uses: Placement[] = []
    for (let p = placement; p?.parent;) {
      p = instances.get(p.parent)
      if (p?.node.tag === "use") uses.push(p)
    }
    let via: string | undefined
    for (const use of uses.toReversed()) {
      chain(use.node, via)
      via = use.record.stableKey
    }
    chain(target, via)
    while (target.tag === "use") {
      const href = target.attrs.href ?? target.attrs["xlink:href"]
      const next = href && tree.ids.get(href.slice(1))
      if (!next || seen.has(next)) break
      via = via ? via + "/" + target.meta.stableKey : target.meta.stableKey
      chain(next, via)
      target = next
    }
    return result
  }
}
