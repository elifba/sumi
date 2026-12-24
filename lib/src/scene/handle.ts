import type { PreRender } from "../core/index.js"
import { apply, type Point } from "../geometry/index.js"
import { project } from "./snapshot.js"
import { descend, type Viewport } from "./transform.js"

export type HandleDescriptor = Readonly<{
  id: string
  pointMm: Point
  label?: string
  guide?: ReturnType<typeof project>
}>

export function locate(tree: PreRender, root: Viewport, id: string) {
  const handle = tree.handles.get(id)
  if (!handle) return
  let view = root
  for (const node of handle.ancestors) {
    const frame = node !== tree.root && (node.tag === "svg" || node.tag === "symbol")
    view = descend(node, view, frame)
  }
  const pointMm = apply(view.map, handle.data.at)
  if (!Number.isFinite(pointMm.x) || !Number.isFinite(pointMm.y)) throw new RangeError("Invalid Handle position.")
  return { data: handle.data, map: view.map, pointMm }
}

export function descriptors(tree: PreRender, root: Viewport): readonly HandleDescriptor[] {
  const result: HandleDescriptor[] = []
  for (const id of tree.handles.keys()) {
    const handle = locate(tree, root, id)
    if (!handle) continue
    const {
      data: { guide, label },
      pointMm,
      map,
    } = handle
    result.push({ id, pointMm, ...(label !== undefined && { label }), ...(guide && { guide: project(guide, map) }) })
  }
  return result
}
