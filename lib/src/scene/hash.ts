import { appearance, inheritance, type ComputedPaint } from "./paint.js"
import { round } from "../math/index.js"
import { canonical, type JSONValue } from "../core/codec.js"
import type { Canvas } from "../canvas/index.js"
import type { Occurrence, PreRender } from "../core/index.js"
import { canvasOf } from "./canvas.js"
import { styleProperties, typography } from "#vocabulary"

declare const crypto: { subtle: { digest(name: string, data: Uint8Array): Promise<ArrayBuffer> } }
declare const TextEncoder: new () => { encode(text: string): Uint8Array }

export async function hash(value: JSONValue): Promise<string> {
  const data = new TextEncoder().encode(canonical(value))
  const result = await crypto.subtle.digest("SHA-256", data)
  return Array.from(new Uint8Array(result), (n) => n.toString(16).padStart(2, "0")).join("")
}

function projection(
  tree: PreRender,
  subject: Occurrence,
  inherited: Map<Occurrence, ComputedPaint>,
  serverCache = new Map<Occurrence, string>(),
  activeServers = new Set<Occurrence>(),
) {
  const { ids } = tree
  const styles: ComputedPaint[] = []
  const active = new Set<Occurrence>()
  function projectServer(server: Occurrence): string {
    const cached = serverCache.get(server)
    if (cached !== undefined) return cached
    activeServers.add(server)
    try {
      const text = canonical(projection(tree, server, inherited, serverCache, activeServers))
      serverCache.set(server, text)
      return text
    } finally {
      activeServers.delete(server)
    }
  }
  function project(node: Occurrence, parent: ComputedPaint): JSONValue {
    if (active.has(node)) throw new TypeError("Cyclic SVG reference.")
    active.add(node)
    const { tag, attrs } = node
    const geometry: Record<string, string> = {}
    for (const [key, value] of Object.entries(attrs)) {
      if (
        (!styleProperties.has(key) || (key === "stroke-width" && node.meta.strokeWidthLocked)) &&
        !key.includes(":") &&
        !["class", "id", "href", "xlink:href", "mask", "clip-path", "xmlns", "style", "role"].includes(key)
      )
        geometry[key] = value
    }
    const colors = appearance(node, parent)
    const paint = { ...colors }
    delete paint.mask
    delete paint["clip-path"]
    for (const key of typography) {
      const value = colors[key]
      if ((tag === "text" || tag === "tspan" || tag === "textPath") && value !== undefined) geometry[key] = value
      delete paint[key]
    }
    if (attrs.filter) {
      paint.filter = attrs.filter
      delete geometry.filter
    }
    styles.push(paint)
    if (tag !== "linearGradient" && tag !== "radialGradient" && tag !== "stop") {
      for (const field of ["fill", "stroke"]) {
        const value = colors[field]
        if (!value?.startsWith("url(#")) continue
        const server = ids.get(value.slice(5, -1))
        if (!server) continue
        if (activeServers.has(server)) {
          if (node.css[field] !== undefined || attrs[field] !== undefined) throw new TypeError("Cyclic SVG reference.")
          continue
        }
        paint[field] = projectServer(server)
      }
    }
    const children: JSONValue[] = []
    for (const child of node.children) {
      if (child.kind === "element") {
        if (
          ![
            "defs",
            "title",
            "desc",
            "metadata",
            "style",
            "mask",
            "clipPath",
            "symbol",
            "pattern",
            "linearGradient",
            "radialGradient",
          ].includes(child.tag)
        )
          children.push(project(child, colors))
      } else if (
        (tag === "text" || tag === "tspan" || tag === "textPath") &&
        (child.kind === "text" || child.kind === "cdata")
      )
        children.push(child.text)
    }
    const reference = attrs.href ?? attrs["xlink:href"]
    if (reference) {
      const target = ids.get(reference.slice(1))
      if (target) children.push(project(target, colors))
    }
    for (const key of ["mask", "clip-path"]) {
      const ref = node.css[key] ?? attrs[key]
      if (!ref || ref === "none") continue
      const target = ids.get(ref.slice(5, -1))
      if (target) children.push(project(target, inherited.get(target) ?? {}))
    }
    active.delete(node)
    return [tag, geometry, children]
  }
  return { geometry: project(subject, inherited.get(subject) ?? {}), styles }
}

function collectRefs(
  tree: PreRender,
  nodes: readonly { style: Readonly<Record<string, string | undefined>> }[],
  fields: readonly string[],
) {
  let inherited: Map<Occurrence, ComputedPaint> | undefined
  const refs: Record<string, string> = {}
  const cache = new Map<Occurrence, string>()
  const active = new Set<Occurrence>()
  for (const { style } of nodes) {
    for (const field of fields) {
      const value = style[field]
      if (!value?.startsWith("url(#") || !value.endsWith(")") || Object.hasOwn(refs, value)) continue
      const target = tree.ids.get(value.slice(5, -1))
      if (!target) continue
      const cached = cache.get(target)
      if (cached !== undefined) refs[value] = cached
      else {
        active.add(target)
        try {
          const text = canonical(projection(tree, target, (inherited ??= inheritance(tree.root)), cache, active))
          cache.set(target, text)
          refs[value] = text
        } finally {
          active.delete(target)
        }
      }
    }
  }
  return inherited ? refs : undefined
}

export function paintServers(
  tree: PreRender,
  nodes: readonly { style: Readonly<Record<string, string | undefined>> }[],
) {
  return collectRefs(tree, nodes, ["fill", "stroke"])
}

export function resources(tree: PreRender, nodes: readonly { style: Readonly<Record<string, string | undefined>> }[]) {
  return collectRefs(tree, nodes, ["mask", "clip-path"])
}

export async function hashes(tree: PreRender, canvas?: Canvas): Promise<{ geometryHash: string; styleHash: string }> {
  const { precision } = tree
  const sheet = canvas ?? canvasOf(tree.original)
  const { geometry: root, styles } = projection(tree, tree.root, inheritance(tree.root))
  const boxes = [sheet.inner, sheet.trim, sheet.bleed].map(({ x, y, width, height }) =>
    [x, y, width, height].map((n) => round(n, precision)),
  )
  const geometry = [sheet.unit, boxes, root]
  return {
    geometryHash: await hash([1, "geometry", precision, geometry]),
    styleHash: await hash([1, "style", precision, styles]),
  }
}
