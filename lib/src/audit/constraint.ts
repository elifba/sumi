import { finite, index, list, name, object, oneOf, tagged, type Decoded, type Guard } from "../core/codec.js"
import { matches } from "../scene/selector.js"

const fixed = object({ kind: oneOf("fixed"), keys: list(name) })
const group = object({ kind: oneOf("group"), selector: name }, { minCount: index, keys: list(name) })
const selection = tagged("kind", { fixed, group })
const fields = { id: name, title: name, targets: selection }
const toleranceMm: Guard<number> = (value, path): value is number => finite(value, path) && value >= 0
const pitch = object({
  ...fields,
  relation: oneOf("perpendicularPitch"),
  basis: oneOf("centerline", "ink"),
  nominalMm: finite,
  toleranceMm,
})
const spacing = object({ ...fields, relation: oneOf("equalSpacing"), axis: oneOf("x", "y"), toleranceMm })
const clearance = object({
  ...fields,
  relation: oneOf("minInkClearance"),
  basis: oneOf("ink"),
  box: oneOf("inner", "trim", "bleed"),
  minMm: finite,
})
const saved = tagged("relation", { perpendicularPitch: pitch, equalSpacing: spacing, minInkClearance: clearance })
export type Saved = Decoded<typeof saved>

export const minimum = { perpendicularPitch: 2, equalSpacing: 3, minInkClearance: 1 }

export const constraint: Guard<Saved> = (value, path): value is Saved => {
  if (!saved(value, path)) return false
  if (value.relation === "perpendicularPitch" && value.nominalMm <= 0) return false
  const { id, targets } = value
  const required = minimum[value.relation]
  const count = targets.kind === "group" ? (targets.minCount ?? required) : required
  if (targets.kind === "group") matches(targets.selector)
  if (count < required) throw new TypeError("Invalid minCount for " + id + ".")
  if (targets.keys && (new Set(targets.keys).size !== targets.keys.length || targets.keys.length < count))
    throw new TypeError("Expected distinct keys for " + id + ".")

  return true
}
