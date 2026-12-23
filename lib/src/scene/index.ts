import { round } from "../math/index.js"
import { canonical, type JSONValue } from "../core/codec.js"
import type { Canvas } from "../canvas/index.js"
import { presentation, type Occurrence, type PreRender } from "../core/index.js"

declare const crypto: { subtle: { digest(name: string, data: Uint8Array): Promise<ArrayBuffer> } }
declare const TextEncoder: new () => { encode(text: string): Uint8Array }

export async function hash(value: JSONValue): Promise<string> {
  const data = new TextEncoder().encode(canonical(value))
  const result = await crypto.subtle.digest("SHA-256", data)
  return Array.from(new Uint8Array(result), (n) => n.toString(16).padStart(2, "0")).join("")
}

export { Scene, type SceneNode } from "./measure.js"
export type { PathQuery, PathResult } from "./query.js"
export { parseDoc, type Doc, type ScopedDoc } from "./doc.js"
export type { Inventory } from "./inventory.js"
export { decodeScene, type SceneSnapshot, type SnapshotNode, type Fingerprints } from "./schema.js"
export type { SceneCanvas } from "../canvas/placement.js"
export type { HandleDescriptor } from "./handle.js"
import { appearance, inheritance, type Appearance } from "./paint.js"
export async function hashes(tree: PreRender, canvas: Canvas): Promise<{ geometryHash: string; styleHash: string }> {
  const { precision, ids } = tree
  const styles: Appearance[] = []
  const inherited = inheritance(tree.root)
  function project(node: Occurrence, parent: Appearance): JSONValue {
    const { tag, attrs } = node
    const geometry: Record<string, string> = {}
    for (const [key, value] of Object.entries(attrs)) {
      if (
        (!Object.hasOwn(presentation, key) || (key === "stroke-width" && node.meta.strokeWidthLocked)) &&
        !key.includes(":") &&
        !["class", "id", "href", "xlink:href", "mask", "clip-path", "xmlns", "style", "role"].includes(key)
      )
        geometry[key] = value
    }
    const colors = appearance(node, parent)
    const paint = { ...colors }
    delete paint.mask
    delete paint["clip-path"]
    for (const key of ["font-family", "font-size", "font-weight", "letter-spacing", "text-anchor"]) {
      const value = colors[key]
      if ((tag === "text" || tag === "tspan" || tag === "textPath") && value !== undefined) geometry[key] = value
      delete paint[key]
    }
    if (attrs.filter) {
      paint.filter = attrs.filter
      delete geometry.filter
    }
    styles.push(paint)
    for (const field of ["fill", "stroke"]) {
      const value = attrs[field]
      if (!value?.startsWith("url(#")) continue
      const server = ids.get(value.slice(5, -1))
      if (server) {
        paint[field] = JSON.stringify(project(server, inherited.get(server) ?? {}))
      }
    }
    const children: JSONValue[] = []
    for (const child of node.children) {
      if (child.kind === "element") {
        if (!["defs", "title", "desc", "metadata", "style", "mask", "clipPath", "symbol"].includes(child.tag))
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
    return [tag, geometry, children]
  }
  const boxes = [canvas.inner, canvas.trim, canvas.bleed].map(({ x, y, width, height }) =>
    [x, y, width, height].map((n) => round(n, precision)),
  )
  const geometry = [canvas.unit, boxes, project(tree.root, {})]
  return {
    geometryHash: await hash([1, "geometry", precision, geometry]),
    styleHash: await hash([1, "style", precision, styles]),
  }
}
