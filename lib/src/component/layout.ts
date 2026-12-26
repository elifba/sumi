import { Canvas } from "../canvas/index.js"
import { childScope, preRender, referenceId, resolve } from "../core/normalize.js"
import { list } from "../core/number.js"
import {
  def,
  defer,
  deferred,
  element,
  inheritSource,
  makeElement,
  iteration,
  revise,
  scopeOf,
  sourceOf,
  type Child,
  type ElementNode,
  type VNode,
} from "../core/vnode.js"
import { Scene } from "../scene/measure.js"
import type { Rect } from "../geometry/index.js"

type Extent = { size: number; origin: number }
export type Measure = (child: Child, horizontal: boolean, href?: string) => Extent
type Expand = (measure: Measure) => readonly VNode[]
type Entry = { node: ElementNode; scope: readonly string[]; owner: Expand | undefined }
const builders = new WeakMap<readonly VNode[], { build: Expand; definition: ElementNode | undefined }>()

export function auto(build: Expand, definition?: ElementNode): ElementNode {
  const children = defer()
  builders.set(children, { build, definition })
  return makeElement("", {}, children)
}

// Keep the probe in local drawing units. Only referenced definitions enter it.
function ruler(
  root: ElementNode,
  visit: (node: ElementNode, scope: readonly string[]) => ElementNode,
  expanded: Map<Expand, readonly VNode[]>,
): (scope: readonly string[], owner: Expand) => Measure {
  const [, , width = 0, height = 0] = list(root.attrs.viewBox, 16).values
  const canvas = Canvas({ width, height, unit: "mm" })
  const namespaces = Object.fromEntries(Object.entries(root.attrs).filter(([key]) => key.startsWith("xmlns:")))
  const caches = new Map<string, Map<Child | string, Rect>>()
  const targets = new Map<string, Entry[]>()
  function record(id: string, entry: Entry) {
    let entries = targets.get(id)
    if (!entries) targets.set(id, (entries = []))
    entries.push(entry)
  }
  function index(node: ElementNode, scope: readonly string[], owner?: Expand) {
    const nextScope = childScope(node, scope)
    let innerScope = nextScope
    if (typeof node.attrs.id === "string" && node.attrs.id) {
      const resolved = resolve(node.attrs.id, nextScope)
      record(resolved, { node, scope: nextScope, owner })
      innerScope = [...nextScope, resolved]
    }
    const builder = builders.get(node.children)
    if (builder?.definition) index(builder.definition, nextScope, builder.build)
    for (const child of node.children) {
      if (child.kind === "element") index(child, innerScope, builder?.build ?? owner)
      if (child.kind === "definition") index(child.node, childScope(child, innerScope), builder?.build ?? owner)
    }
  }
  index(root, [])
  function findTarget(id: string, activeOwner?: Expand): Entry | undefined {
    const entries = targets.get(id)
    if (!entries?.length) return undefined
    for (const entry of entries) {
      if (!entry.owner || entry.owner === activeOwner) return entry
    }
    for (const entry of entries) {
      if (entry.owner && expanded.get(entry.owner)?.length !== 0) return entry
    }
    return undefined
  }
  function bounds(child: Child, scope: readonly string[], activeOwner: Expand) {
    const group = visit(element("g", { children: child }), scope)
    const definitions = new Set<Entry>()
    const included = new Set<ElementNode>()
    function collect(node: ElementNode, nodeScope: readonly string[]) {
      const nextScope = childScope(node, nodeScope)
      const innerScope =
        typeof node.attrs.id === "string" && node.attrs.id
          ? [...nextScope, resolve(node.attrs.id, nextScope)]
          : nextScope
      for (const key of ["href", "xlink:href", "mask", "clip-path", "fill", "stroke"]) {
        const value = node.attrs[key]
        if (typeof value !== "string") continue
        const raw = key.endsWith("href")
          ? value.startsWith("#")
            ? value.slice(1)
            : undefined
          : value.match(/^url\(#(.+)\)$/)?.[1]
        if (!raw) continue
        const id = referenceId(raw, nextScope)
        const target = findTarget(id, activeOwner)
        if (target && !included.has(target.node)) definitions.add(target)
      }
      for (const member of node.children) {
        const nested = member.kind === "definition" ? member.node : member
        if (nested.kind !== "element" || included.has(nested)) continue
        included.add(nested)
        collect(nested, member.kind === "definition" ? childScope(member, innerScope) : innerScope)
      }
    }
    collect(group, scope)
    // Set iteration follows transitive references. A target inside another target already has a definition.
    for (const target of definitions) if (!included.has(target.node)) collect(target.node, target.scope)
    const probeIds = new Map<string, string>()
    let nextProbeId = 0
    function probeId(id: string): string {
      let mapped = probeIds.get(id)
      if (!mapped) {
        mapped = "p" + nextProbeId++
        probeIds.set(id, mapped)
      }
      return mapped
    }
    function bind(node: ElementNode, nodeScope: readonly string[]): ElementNode {
      const nextScope = childScope(node, nodeScope)
      const attrs: Record<string, unknown> = { ...node.attrs }
      let innerScope = nextScope
      if (typeof attrs.id === "string" && attrs.id) {
        const resolved = resolve(attrs.id, nextScope)
        attrs.id = probeId(resolved)
        innerScope = [...nextScope, resolved]
      }
      for (const key of ["href", "xlink:href", "mask", "clip-path", "fill", "stroke"]) {
        const value = attrs[key]
        if (typeof value !== "string") continue
        if (key === "href" || key === "xlink:href") {
          if (value.startsWith("#")) attrs[key] = "#" + probeId(referenceId(value.slice(1), nextScope))
        } else if (value.startsWith("url(#") && value.endsWith(")")) {
          attrs[key] = "url(#" + probeId(referenceId(value.slice(5, -1), nextScope)) + ")"
        }
      }
      const children = node.children.map((member) => {
        if (member.kind === "element") return bind(member, innerScope)
        if (member.kind === "definition") return def(bind(member.node, childScope(member, innerScope)))
        return member
      })
      return revise(node, { attrs, children })
    }
    const external = [...definitions].filter((target) => !included.has(target.node))
    const probe = element("svg", {
      ...namespaces,
      viewBox: [0, 0, width, height],
      children: [
        element("defs", { children: external.map((entry) => bind(visit(entry.node, entry.scope), entry.scope)) }),
        bind(group, scope),
      ],
    })
    const scene = Scene(
      preRender(probe, { precision: 16, ...(root.extensions && { extensions: root.extensions }) }),
      canvas,
    )
    const item = scene.nodes[0]
    if (item?.boundsKind.geometry !== "analytic" || !item.geometryBounds)
      throw new RangeError("Cannot measure the geometry. Supply a numeric size.")
    return item.geometryBounds
  }
  return (scope, owner) => (child, horizontal, href) => {
    const scopeKey = scope.join("\0")
    let cache = caches.get(scopeKey)
    if (!cache) caches.set(scopeKey, (cache = new Map()))
    const key: Child | string = href && href.startsWith("#") ? "ref:" + referenceId(href.slice(1), scope) : child
    let box = cache.get(key)
    if (!box) {
      box = bounds(child, scope, owner)
      cache.set(key, box)
    }
    const size = horizontal ? box.width : box.height
    if (!Number.isFinite(size) || size <= 0) throw new RangeError("Expected a positive measured size.")
    return { size, origin: horizontal ? box.x : box.y }
  }
}

export function layout(root: ElementNode): ElementNode {
  if (!deferred(root)) return root
  const expanded = new Map<Expand, readonly VNode[]>()
  const scopedExpanded = new Map<string, Map<Expand, readonly VNode[]>>()
  const active = new Set<Expand>()
  const measureFor = ruler(root, visit, expanded)
  function visit(parent: ElementNode, scope: readonly string[]): ElementNode {
    if (!deferred(parent)) return parent
    const nextScope = childScope(parent, scope)
    const innerScope =
      typeof parent.attrs.id === "string" && parent.attrs.id
        ? [...nextScope, resolve(parent.attrs.id, nextScope)]
        : nextScope
    const children: VNode[] = []
    for (const node of parent.children) {
      if (!deferred(node)) children.push(node)
      else if (node.kind === "definition") children.push(def(visit(node.node, childScope(node, innerScope))))
      else if (node.kind === "element") {
        const build = builders.get(node.children)?.build
        if (!build) children.push(visit(node, innerScope))
        else {
          const nodeScope = childScope(node, innerScope)
          const scopeKey = nodeScope.join("\0")
          let byBuild = scopedExpanded.get(scopeKey)
          if (!byBuild) scopedExpanded.set(scopeKey, (byBuild = new Map()))
          let items = byBuild.get(build)
          if (!items) {
            if (active.has(build)) throw new TypeError("Cyclic automatic placement.")
            active.add(build)
            items = build(measureFor(nodeScope, build))
            if (items.some(deferred)) items = visit(element("g", { children: items }), nodeScope).children
            byBuild.set(build, items)
            expanded.set(build, items)
            active.delete(build)
          }
          const origin = sourceOf(node)
          if (origin) items = items.map((item) => inheritSource(item, origin))
          // An enclosing Repeat may have attached its scope to the pending group.
          const scopes = []
          for (let s = scopeOf(node); s; s = s.nested) scopes.push(s)
          for (const { id, key, row } of scopes.toReversed()) {
            const copies: VNode[] = []
            iteration(copies, items, id, key, row)
            items = copies
          }
          for (const item of items) children.push(item)
        }
      }
    }
    return revise(parent, { children })
  }
  return visit(root, [])
}
