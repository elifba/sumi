import {
  canonical,
  decode,
  finite,
  list,
  name,
  object,
  oneOf,
  tagged,
  type Decoded,
  type Guard,
} from "../core/codec.js"
import { bounds } from "../scene/schema.js"
import { constraint } from "../audit/check/schema.js"
import { patch, validatePaintRules, variantId } from "../matrix/schema.js"
import { combine } from "../matrix/patch.js"
import { distinct, location, point, positive, scope, validateScope, type Scope } from "./scope.js"

type Patch = Decoded<typeof patch>
const edit: Guard<Patch> = (value, path): value is Patch => {
  if (!patch(value, path)) return false
  if (value.rules) validatePaintRules(value.rules, 100)
  return (
    value.profile !== undefined ||
    Object.keys(value.params ?? {}).length > 0 ||
    Object.keys(value.style ?? {}).length > 0 ||
    Object.values(value.rules ?? {}).some((block) => Object.keys(block).length > 0)
  )
}
const cell = object({ variantId, patch: edit })
const primitive = tagged("kind", {
  callout: object({ kind: oneOf("callout"), id: name, text: name }, { stableKey: name, bounds }),
  dimension: object(
    { kind: oneOf("dimension"), id: name },
    { from: point, to: point, keys: list(name, 2), text: name },
  ),
  construction: object(
    { kind: oneOf("construction"), id: name },
    { points: list(point), center: point, radius: positive, start: finite, end: finite },
  ),
  ghost: object(
    { kind: oneOf("ghost"), id: name },
    { points: list(point), patch: edit, cells: list(cell), check: constraint },
  ),
  questionPin: object({ kind: oneOf("questionPin"), id: name, point, text: name }, { options: list(name) }),
})
const schema = object(
  { schemaVersion: oneOf("sumi.overlay/1"), unit: oneOf("mm"), ...scope, id: name, primitives: list(primitive) },
  location,
)
export type OverlayPacket = Decoded<typeof schema>

export function decodeOverlay(value: unknown, active?: Scope): OverlayPacket {
  const result = decode(schema, value)
  validateScope(result, active)
  const { target, primitives } = result
  distinct(
    primitives.map((entry) => entry.id),
    "primitive ID",
  )
  for (const entry of primitives) {
    switch (entry.kind) {
      case "callout":
        if (!!entry.stableKey === !!entry.bounds) throw new TypeError("Select one callout target.")
        break
      case "dimension":
        if (entry.keys ? entry.from || entry.to : !entry.from || !entry.to)
          throw new TypeError("Select two points or two keys.")
        break
      case "construction": {
        const arc = [entry.center, entry.radius, entry.start, entry.end].filter((v) => v !== undefined)
        if (entry.points ? arc.length || entry.points.length < 2 : arc.length !== 4)
          throw new TypeError("Supply a polyline or an arc.")
        break
      }
      case "ghost":
        if (Number(!!entry.patch) + Number(!!entry.cells) + Number(!!entry.check) > 1)
          throw new TypeError("Separate single, batch and Check edits.")
        if (entry.cells) {
          if (!entry.cells.length || !target || !("matrix" in target) || target.variantId !== undefined)
            throw new TypeError("A batch needs cells and a whole Matrix target.")
          distinct(
            entry.cells.map((c) => c.variantId),
            "cell ID",
          )
        } else if (entry.patch && (!target || "svg" in target || ("matrix" in target && !target.variantId)))
          throw new TypeError("A patch needs a Drawing or cell target.")
        if (!entry.check && !entry.patch && !entry.cells && !entry.points?.length) throw new TypeError("Empty ghost.")
        if (entry.check && !target) throw new TypeError("Missing Check target.")
    }
  }
  return result
}

const matrix = object({
  kind: oneOf("cartesian", "collection", "assembly"),
  variantIds: list(variantId),
  scopeVariantIds: list(variantId),
})
type Preview = Scope & { preview: string; matrix?: Decoded<typeof matrix> }

export function approvalKey(packet: OverlayPacket, candidateId: string, active: Preview): string {
  const { id, primitives, target } = decodeOverlay(packet, active)
  const candidate = primitives.find((p) => p.id === candidateId)
  if (candidate?.kind !== "ghost" || !(candidate.cells || candidate.patch || candidate.check))
    throw new TypeError("Select an editable ghost.")
  decode(name, active.preview)
  if (target && "matrix" in target) {
    const state = active.matrix
    if (!state) throw new TypeError("Supply the current Matrix and approved scope.")
    const { variantIds, scopeVariantIds, kind } = decode(matrix, state)
    distinct(variantIds, "Matrix cell ID")
    distinct(scopeVariantIds, "scope cell ID")
    const known = new Set(variantIds)
    const allowed = new Set(scopeVariantIds)
    const edits =
      candidate.cells ??
      (candidate.patch && target.variantId ? [{ variantId: target.variantId, patch: candidate.patch }] : [])
    if (scopeVariantIds.some((key) => !known.has(key)) || edits.some((e) => !known.has(e.variantId)))
      throw new TypeError("Unknown Matrix cell.")
    if (target.variantId && !allowed.has(target.variantId)) throw new TypeError("Cell outside approved scope.")
    if (candidate.check && !target.variantId && (!known.size || allowed.size !== known.size))
      throw new TypeError("A Matrix Check requires every cell in the approved scope.")
    const changes = combine(variantIds, edits, kind === "assembly")
    for (const key of changes.keys()) if (!allowed.has(key)) throw new TypeError("Cell outside approved scope.")
  }
  return canonical([
    id,
    candidate,
    packet.surface,
    packet.revision,
    target ?? null,
    packet.side ?? null,
    active.matrix ?? null,
    active.preview,
  ])
}
