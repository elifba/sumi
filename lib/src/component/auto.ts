import { Canvas } from "../canvas/index.js"
import { preRender } from "../core/normalize.js"
import { list } from "../core/number.js"
import {
  def,
  defer,
  deferred,
  element,
  makeElement,
  iteration,
  revise,
  scopeOf,
  type Child,
  type ElementNode,
  type VNode,
} from "../core/vnode.js"
import { inspectScene } from "../scene/measure.js"
import type { Box } from "../scene/bounds.js"

type Extent = { size: number; origin: number }
export type Measure = (child: Child, horizontal: boolean, href?: string) => Extent
type Expand = (measure: Measure) => readonly VNode[]
const builders = new WeakMap<readonly VNode[], Expand>()

export function auto(build: Expand): ElementNode {
  const children = defer()
  builders.set(children, build)
  return makeElement("", {}, children)
}

// Keep the probe in local drawing units. Only referenced definitions enter it.
function ruler(root: ElementNode, visit: (node: ElementNode) => ElementNode): Measure {
  const [, , width = 0, height = 0] = list(root.attrs.viewBox, 16).values
  const canvas = Canvas({ width, height, unit: "mm" })
  const cache = new Map<Child, Box>()
  const targets = new Map<string, ElementNode>()
  function index(node: ElementNode) {
    if (typeof node.attrs.id === "string") targets.set(node.attrs.id, node)
    for (const child of node.children) {
      if (child.kind === "element") index(child)
      if (child.kind === "definition") index(child.node)
    }
  }
  index(root)
  function bounds(child: Child) {
    const group = visit(element("g", { children: child }))
    const definitions = new Set<ElementNode>()
    const included = new Set<ElementNode>()
    function collect(node: ElementNode) {
      for (const key of ["href", "xlink:href", "mask", "clip-path", "fill", "stroke"]) {
        const value = node.attrs[key]
        if (typeof value !== "string") continue
        const id = key.endsWith("href") ? value.slice(1) : value.match(/^url\(#(.+)\)$/)?.[1]
        const target = id && targets.get(id)
        if (target) definitions.add(target)
      }
      for (const member of node.children) {
        const nested = member.kind === "definition" ? member.node : member
        if (nested.kind !== "element" || included.has(nested)) continue
        included.add(nested)
        collect(nested)
      }
    }
    collect(group)
    // Set iteration follows transitive references. A target inside another target already has a definition.
    for (const target of definitions) if (!included.has(target)) collect(target)
    const external = [...definitions].filter((target) => !included.has(target))
    const probe = element("svg", {
      viewBox: [0, 0, width, height],
      children: [element("defs", { children: external.map(visit) }), group],
    })
    const scene = inspectScene(preRender(probe, { precision: 16 }), canvas)
    const item = scene.nodes[0]
    if (item?.bboxKind.geometry !== "analytic" || !item.geometryBboxMm)
      throw new RangeError("Cannot measure the geometry. Supply a numeric size.")
    return item.geometryBboxMm
  }
  return (child, horizontal, href) => {
    const key = href ?? child
    let box = cache.get(key)
    if (!box) {
      box = bounds(child)
      cache.set(key, box)
    }
    const size = horizontal ? box.w : box.h
    if (!Number.isFinite(size) || size <= 0) throw new RangeError("Expected a positive measured size.")
    return { size, origin: horizontal ? box.x : box.y }
  }
}

export function layout(root: ElementNode): ElementNode {
  if (!deferred(root)) return root
  const measure = ruler(root, visit)
  const expanded = new Map<Expand, readonly VNode[]>()
  const active = new Set<Expand>()
  function visit(parent: ElementNode): ElementNode {
    if (!deferred(parent)) return parent
    const children: VNode[] = []
    for (const node of parent.children) {
      if (!deferred(node)) children.push(node)
      else if (node.kind === "definition") children.push(def(visit(node.node)))
      else if (node.kind === "element") {
        const build = builders.get(node.children)
        if (!build) children.push(visit(node))
        else {
          let items = expanded.get(build)
          if (!items) {
            if (active.has(build)) throw new TypeError("Cyclic automatic placement.")
            active.add(build)
            items = build(measure)
            if (items.some(deferred)) items = visit(element("g", { children: items })).children
            expanded.set(build, items)
            active.delete(build)
          }
          // An enclosing Repeat may have attached its scope to the pending group.
          const scopes = []
          for (let scope = scopeOf(node); scope; scope = scope.nested) scopes.push(scope)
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
  return visit(root)
}
