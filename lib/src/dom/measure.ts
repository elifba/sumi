import { project, union } from "#bounds"
import { isSceneFor } from "#measure"
import { opacity } from "#paint"
import type { Document, RenderOptions } from "@elifba/sumi/core"
import { decodeScene, type Fingerprints, type Scene, type SceneSnapshot, type SnapshotNode } from "@elifba/sumi/scene"
import type { Mount } from "./index.js"

function combine(node: SnapshotNode, children: SnapshotNode[], keepInkUnknown = false): void {
  for (const kind of ["geometry", "stroke", "ink"] as const) {
    if (kind === "ink" && keepInkUnknown) continue
    if (node.boundsKind[kind] !== "unknown" || children.some((child) => child.boundsKind[kind] === "unknown")) continue
    const field = `${kind}Bounds` as const
    for (const child of children) node[field] = union(node[field], child[field])
    node.boundsKind[kind] = children.some((child) => child.boundsKind[kind] === "dom") ? "dom" : "analytic"
    if (children.some((child) => child.conservative)) node.conservative = true
  }
}

export async function enrichWithDOM(
  scene: Scene,
  { root, meta, tree, extensions }: Mount,
  {
    preview,
    ...fingerprints
  }: Fingerprints & { preview?: (input: Document, options: RenderOptions) => Promise<Uint8Array> } = {},
): Promise<SceneSnapshot> {
  if (!isSceneFor(scene, tree)) throw new TypeError("Expected the mounted Scene.")
  // Force layout so that the browser requests the selected fonts before we wait.
  root.getBoundingClientRect()
  await root.ownerDocument.fonts.ready
  if (!root.isConnected) throw new TypeError("Expected a connected SVG mount.")
  const view = root.ownerDocument.defaultView
  if (!view) throw new TypeError("Expected a browser document.")
  const snapshot = scene.snapshot(fingerprints)
  if (!root.getClientRects().length) return snapshot
  const elements = new Map<string, SVGGraphicsElement>()
  for (const element of root.querySelectorAll<SVGGraphicsElement>("text, tspan, use")) {
    const key = meta.get(element)?.stableKey
    if (key) elements.set(key, element)
  }
  const clipped = new Set<string>()
  const filtered = new Set<string>()
  const hidden = new Set<string>()
  const children = new Map<string, SnapshotNode[]>()
  for (const node of snapshot.nodes) {
    const { parent, stableKey, style, tag } = node
    if (parent) {
      const group = children.get(parent) ?? []
      group.push(node)
      children.set(parent, group)
    }
    if ((parent && hidden.has(parent)) || style.display === "none") hidden.add(stableKey)
    if ((parent && filtered.has(parent)) || (style.filter && style.filter !== "none")) filtered.add(stableKey)
    if (
      (parent && clipped.has(parent)) ||
      (parent && tag === "svg" && style.overflow !== "visible") ||
      [style.mask, style["clip-path"]].some((value) => value && value !== "none")
    )
      clipped.add(stableKey)
  }
  for (const node of snapshot.nodes.toReversed()) {
    const { stableKey, tag, boundsKind, localToMm } = node
    if (hidden.has(stableKey)) continue
    const group = (children.get(stableKey) ?? []).filter((child) => !hidden.has(child.stableKey))
    if ((tag === "g" || tag === "svg") && group.length) {
      combine(node, group, clipped.has(stableKey) || filtered.has(stableKey))
      continue
    }
    const element = elements.get(stableKey)
    if (!element || boundsKind.geometry !== "unknown") continue
    const box = element.getBBox()
    if (!box.width && !box.height) {
      if (tag !== "use" && !element.textContent) {
        boundsKind.geometry = boundsKind.stroke = boundsKind.ink = "analytic"
      }
      continue
    }
    node.geometryBounds = project(localToMm, box)
    boundsKind.geometry = "dom"
    const [a, b, c, d] = localToMm
    if ((a || d) && (b || c)) node.conservative = true
    // A use instance does not expose its painted descendants.
    if (tag === "use") continue
    const paint = view.getComputedStyle(element)
    const colors = {
      fill: paint.fill,
      stroke: paint.stroke,
      "fill-opacity": paint.fillOpacity,
      "stroke-opacity": paint.strokeOpacity,
    }
    if (
      (opacity(colors, "stroke") !== 0 && paint.strokeWidth !== "0px") ||
      group.some((child) => child.boundsKind.stroke === "unknown")
    )
      continue
    boundsKind.stroke = "analytic"
    if (boundsKind.ink !== "unknown" || clipped.has(stableKey) || filtered.has(stableKey) || paint.filter !== "none")
      continue
    if (group.some((child) => child.boundsKind.ink === "unknown")) continue
    if (opacity(colors, "fill") !== 0 && paint.visibility === "visible" && paint.opacity !== "0") {
      node.inkBounds = { ...node.geometryBounds }
      boundsKind.ink = "dom"
      if (group.some((child) => !child.inkBounds)) node.conservative = true
    } else combine(node, group)
  }
  if (preview) {
    const bytes = await preview([...tree.prolog, tree.original], {
      precision: tree.precision,
      ...(extensions && { extensions }),
    })
    const reader = new FileReader()
    snapshot.previewPNG = await new Promise<string>((resolve, reject) => {
      reader.addEventListener("load", () => resolve(String(reader.result).split(",")[1] ?? ""))
      reader.addEventListener("error", () => reject(reader.error))
      reader.readAsDataURL(new Blob([new Uint8Array(bytes)], { type: "image/png" }))
    })
    if (!root.isConnected) throw new TypeError("Expected a connected SVG mount.")
  }
  return decodeScene(snapshot)
}
