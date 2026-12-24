import type { PreRender } from "./normalize.js"
import { revise, type ElementNode } from "./vnode.js"

export interface Extension {
  readonly name: string
  readonly transform?: (tree: PreRender) => ElementNode
  readonly validate?: (tree: PreRender) => void
  readonly lint?: (tree: PreRender) => readonly string[]
}

export interface Dialect extends Extension {
  readonly namespaces: Readonly<Record<string, string>>
  readonly elements?: readonly string[]
  readonly attributes?: readonly string[]
  readonly metadata?: ElementNode
  readonly layer?: (layer: NonNullable<ElementNode["layer"]>) => Readonly<Record<string, string>>
}

export type RenderOptions = { precision?: number; extensions?: readonly (Extension | Dialect)[] }

export function dialects(root: ElementNode, extensions: readonly (Extension | Dialect)[]) {
  const namespaces: Record<string, string> = {}
  const elements = new Set<string>()
  const attributes = new Set<string>()
  const metadata: ElementNode[] = []
  const layers: NonNullable<Dialect["layer"]>[] = []
  for (const dialect of extensions) {
    if (!("namespaces" in dialect)) continue
    for (const [prefix, uri] of Object.entries(dialect.namespaces)) {
      if (!/^[A-Za-z_][\w.-]*$/.test(prefix)) throw new TypeError("Invalid namespace prefix.")
      const key = "xmlns:" + prefix
      if ((root.attrs[key] ?? uri) !== uri || (namespaces[key] ?? uri) !== uri)
        throw new TypeError(`Conflicting namespace ${prefix}.`)
      namespaces[key] = uri
    }
  }
  for (const dialect of extensions) {
    if (!("namespaces" in dialect)) continue
    function admit(names: readonly string[], target: Set<string>): void {
      for (const name of names) {
        const colon = name.indexOf(":")
        if (!/^[A-Za-z_][\w.-]*:[A-Za-z_][\w.-]*$/.test(name) || !namespaces["xmlns:" + name.slice(0, colon)])
          throw new TypeError(`Invalid dialect name ${name}.`)
        target.add(name)
      }
    }
    admit(dialect.elements ?? [], elements)
    admit(dialect.attributes ?? [], attributes)
    if (dialect.layer) layers.push(dialect.layer)
    if (dialect.metadata) {
      if (dialect.metadata.tag !== "metadata") throw new TypeError("Expected root metadata.")
      elements.add("metadata")
      metadata.push(dialect.metadata)
    }
  }
  const document =
    metadata.length || Object.keys(namespaces).length
      ? revise(root, { attrs: { ...root.attrs, ...namespaces }, children: [...metadata, ...root.children] })
      : root
  return { elements, attributes, document, namespaces, layers }
}
