import { decode, index, list, name, object, oneOf, tagged, type Decoded, type Guard } from "../core/codec.js"
import { location, point, region, scope, validateScope, type Scope } from "./scope.js"

const selection = tagged("kind", {
  pick: object({ kind: oneOf("pick"), stableKey: name }),
  region: object({ kind: oneOf("region"), ...region }),
  measure: object({ kind: oneOf("measure"), from: point, to: point }),
  lock: object({ kind: oneOf("lock"), target: name }),
})
const schema = object(
  {
    schemaVersion: oneOf("sumi.attention/1"),
    unit: oneOf("mm"),
    ...scope,
  },
  {
    ...location,
    cursor: point,
    penHover: point,
    hoveredStableKey: name,
    cycle: object({ index, hits: list(name) }),
    selections: list(selection),
    reply: object({ overlayId: name, questionId: name, text: name }),
    deskStream: object({ kind: oneOf("preview", "keyframe", "composite"), ref: name }),
  },
)

export type LiveAttention = Decoded<typeof schema>
export const attention: Guard<LiveAttention> = (value, path): value is LiveAttention => {
  if (!schema(value, path)) return false
  validateScope(value)
  return !value.cycle || value.cycle.index < value.cycle.hits.length
}

export function decodeAttention(value: unknown, active?: Scope): LiveAttention {
  const result = decode(attention, value)
  if (active) validateScope(result, active)
  return result
}
