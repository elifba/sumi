import type { PreRender } from "../core/index.js"
import { apply, type Point } from "../geometry/index.js"
import { project } from "./snapshot.js"
import { descend, type Viewport } from "./transform.js"

export type HandleDescriptor = Readonly<{
  id: string
  point: Point
  label?: string
  guide?: ReturnType<typeof project>
  vary?: readonly string[]
}>

export function locate(tree: PreRender, root: Viewport, id: string) {
  const handle = tree.handles.get(id)
  if (!handle) return
  let view = root
  for (const node of handle.ancestors) {
    const frame = node !== tree.root && (node.tag === "svg" || node.tag === "symbol")
    view = descend(node, view, frame)
  }
  const point = apply(view.map, handle.data.at)
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new RangeError("Invalid Handle position.")
  return { data: handle.data, map: view.map, point }
}

export function descriptors(tree: PreRender, root: Viewport): readonly HandleDescriptor[] {
  const result: HandleDescriptor[] = []
  for (const id of tree.handles.keys()) {
    const handle = locate(tree, root, id)
    if (!handle) continue
    const {
      data: { guide, label, vary },
      point,
      map,
    } = handle
    result.push({
      id,
      point,
      ...(label !== undefined && { label }),
      ...(guide && { guide: project(guide, map) }),
      ...(vary && { vary }),
    })
  }
  return result
}
