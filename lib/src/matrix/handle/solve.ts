import { sheets } from "../../canvas/coordinates.js"
import { decode, dictionary, name } from "../../core/codec.js"
import { preRender, type Document } from "../../core/index.js"
import { authoredRoot } from "../../core/vnode.js"
import { apply, inverse, type Point } from "../../geometry/index.js"
import { locate } from "../../scene/handle.js"
import { viewport } from "../../scene/transform.js"
import { isParametric, type ParametricDrawing } from "../drawing.js"
import type { Cell, Matrix } from "../expand.js"
import { bindings, point } from "./index.js"
import { isNumericParam, resolveParams, snap, type Schema, type Values } from "../param.js"
import { parameter } from "../schema.js"
import { vary } from "./vary.js"

type Params = Values<Schema>
type Target<S extends Schema> = Readonly<{
  revision: string
  params?: Values<S>
  profile?: string | null
}> &
  (
    | { drawing: ParametricDrawing<S>; matrix?: never; variantId?: never }
    | { matrix: Matrix; variantId: string; drawing?: never }
  )
type Start<S extends Schema> = Readonly<{ pointer: Point; params: Values<S> }>
type Preview<S extends Schema> = Readonly<{
  revision: string
  status: "ok" | "unchanged" | "cancelled"
  params: Values<S>
}>

function find(document: Document, id: string) {
  const tree = preRender(document)
  const canvas = sheets.get(authoredRoot(tree.original))
  if (!canvas) throw new TypeError("Expected an SVG component.")
  return locate(tree, viewport(tree.root, canvas), id)
}

function adjust(schema: Schema, initial: Params, patch: unknown): Params {
  const changes = decode(dictionary(parameter), patch)
  const edits = Object.entries(changes).map(([key, value]) => {
    const field = schema[key]
    return [key, isNumericParam(field) && typeof value === "number" ? snap(value, field) : value] as const
  })
  return resolveParams(schema, { ...initial, ...Object.fromEntries(edits) })
}

function complete(schema: Schema, values: Params): Params {
  const decoded = resolveParams(schema, values)
  if (Object.keys(values).length !== Object.keys(schema).length) throw new TypeError("Expected all starting Params.")
  return decoded
}

// A drag keeps its revision and original cell. Resolve edits and exclusions again for each preview.
const selections = new WeakMap<Matrix, { revision: string; cell: Cell }>()
function selectedCell(matrix: Matrix, variantId: string, revision: string) {
  const previous = selections.get(matrix)
  if (previous?.revision === revision && previous.cell.variantId === variantId) return previous.cell
  const cell = matrix.expand().cells.find((entry) => entry.variantId === variantId)
  if (cell) selections.set(matrix, { revision, cell })
  else selections.delete(matrix)
  return cell
}

export function solveHandle<S extends Schema = Schema>(
  target: Target<S>,
  id: string,
  targetPoint: Point,
  start: Start<NoInfer<S>>,
): Preview<S>
export function solveHandle(
  target: Target<Schema>,
  id: string,
  targetPoint: Point,
  start: Start<Schema>,
): Preview<Schema> {
  const { revision } = target
  if (!name(revision, "revision")) throw new TypeError("Expected a revision.")
  const cell = target.matrix && selectedCell(target.matrix, target.variantId, revision)
  const schema = target.drawing?.params ?? cell?.params
  if (!schema) return { revision, status: "cancelled", params: target.params ?? start.params }
  const initial = complete(schema, start.params)
  const current = target.params ? complete(schema, target.params) : initial
  const previous = { revision, status: "unchanged", params: current } as const
  const cancelled = { revision, status: "cancelled", params: current } as const
  const selection = cell?.resolve()
  function render(params: Params): Document {
    if (target.drawing) {
      if (!isParametric(target.drawing)) throw new TypeError("Invalid Drawing.")
      return target.drawing(
        params,
        target.profile === undefined || target.profile === null ? {} : { profile: target.profile },
      )
    }
    if (!cell || !selection) throw new TypeError("Missing Matrix cell.")
    return cell.render(
      cell.resolve(undefined, {
        ...selection,
        params,
        profile: target.profile === undefined ? selection.profile : target.profile,
      }),
    )
  }
  const handle = find(render(initial), id)
  if (!handle) return cancelled
  const binding = bindings.get(handle.data)
  if (!binding) return cancelled
  try {
    const map = inverse(handle.map)
    const ptr = apply(map, decode(point, targetPoint))
    const first = apply(map, decode(point, start.pointer))
    let patch: unknown
    if ("solve" in binding) patch = binding.solve(ptr, first)
    else {
      const goal = { x: handle.data.at.x + (ptr.x - first.x), y: handle.data.at.y + (ptr.y - first.y) }
      patch = vary(schema, binding.vary, current, goal, (changes) => {
        const trial = find(binding.trial(changes), id)
        if (!trial) throw new RangeError("Missing trial Handle.")
        return apply(map, trial.point)
      })
      if (!patch) return previous
    }
    const params = adjust(schema, initial, patch)
    const result = find(render(params), id)
    if (!result) return cancelled
    inverse(result.map)
    return { revision, status: "ok", params }
  } catch {
    // Invalid trials must not replace the host's last valid preview.
    return previous
  }
}
