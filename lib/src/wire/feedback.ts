import {
  canonical,
  decode,
  finite,
  flag,
  list,
  name,
  object,
  oneOf,
  tagged,
  text,
  type Guard,
  type Decoded,
} from "../core/codec.js"
import { bounds, size, source as location } from "../scene/schema.js"
import { constraint } from "../audit/constraint.js"
import { decodeVariant, parameter, variantId, type Variant } from "../matrix/schema.js"
import { attention } from "./attention.js"
import { distinct, point, positive, region, scope, side, target, validateScope, type Scope } from "./scope.js"

const pressure: Guard<number> = (value, path): value is number => finite(value, path) && value >= 0 && value <= 1
const sample = object({ xMm: finite, yMm: finite }, { pressure, tiltDeg: finite })
const stroke = object({ points: list(sample) }, { intent: oneOf("guide", "angle", "fill") })
const underlay = object(
  { available: flag },
  {
    ref: name,
    translateMm: point,
    scale: positive,
    rotationDeg: finite,
    pairs: list(object({ sourcePx: point, targetMm: point })),
    homography: list(finite, 9),
    dpiHint: positive,
    multiply: flag,
    cleanScan: flag,
  },
)
const shape = tagged("kind", {
  line: object({ kind: oneOf("line"), fromMm: point, toMm: point }),
  rect: object({ kind: oneOf("rect"), ...region }),
  circle: object({ kind: oneOf("circle"), centerMm: point, radiusMm: positive }),
})
const draft = object({}, { strokes: list(stroke), shapes: list(shape), underlay })
const pin = object(
  { stableKey: name, status: oneOf("open", "resolved"), text: name },
  {
    detached: flag,
    bboxMm: bounds,
    source: location,
    suggestedId: name,
    candidates: list(name),
  },
)
const review = object(
  {},
  {
    strokes: list(stroke),
    captures: list(object({ ref: name, tag: name })),
    regions: list(object(region, { hits: list(name) })),
    pins: list(pin),
    constraints: list(object({ status: oneOf("draft", "confirmed"), check: constraint })),
  },
)
const measurement = object(
  { fromMm: point, toMm: point, distanceMm: size, angleDeg: finite },
  { basis: oneOf("ink", "centerline"), kind: oneOf("segment", "pitch"), checkProposal: constraint },
)
const matrixScope = object(
  { scopeVariants: list(variantId) },
  {
    axes: list(object({ name, values: list(parameter) })),
    rules: list(
      object(
        { id: name, before: text, after: text },
        { words: list(object({ kind: oneOf("same", "add", "remove"), text })) },
      ),
    ),
  },
)
const diffIntent = object(
  { a: target, b: target, intent: oneOf("style-only", "revert-delta", "keep-a", "accept-b") },
  {
    keys: list(object({ side, stableKey: name })),
    regions: list(object({ side, ...region })),
  },
)
const directive = tagged("kind", {
  prompt: object({ kind: oneOf("prompt"), text: name }),
  voice: object({ kind: oneOf("voice"), text: name }),
  pin: object({ kind: oneOf("pin"), item: oneOf("param", "scene", "finding", "variant", "frame"), ref: name }),
})
const variant: Guard<Variant> = (value): value is Variant => {
  decodeVariant(value)
  return true
}
const schema = object(
  { schemaVersion: oneOf("sumi.feedback/1"), ...scope },
  {
    target,
    canvas: object({ unit: oneOf("mm", "cm", "in", "pt", "px"), widthMm: positive, heightMm: positive }),
    variant,
    draft,
    review,
    measurements: list(measurement),
    matrixScope,
    diffIntent,
    locks: list(name),
    liveAttention: attention,
    directives: list(directive),
  },
)
export type FeedbackPacket = Decoded<typeof schema>

export function decodeFeedback(value: unknown): FeedbackPacket {
  const result = decode(schema, value)
  const {
    surface,
    revision,
    target: source,
    variant: current,
    diffIntent: diff,
    matrixScope: selection,
    liveAttention: live,
  } = result
  if (result.draft && (source || surface !== "single")) throw new TypeError("Draft requires a blank sheet.")
  if (result.review && (!source || surface !== "single")) throw new TypeError("Review requires a single target.")
  if (surface === "diff") {
    if (!diff || source) throw new TypeError("Identify both Diff targets in diffIntent.")
  } else {
    if (diff) throw new TypeError("Use diffIntent on a Diff.")
    validateScope(result)
    if (surface === "single" && !source && !result.canvas) throw new TypeError("A blank Draft needs a Canvas.")
  }
  if (current) {
    const identity =
      "drawing" in current ? { drawing: current.drawing } : { matrix: current.matrix, variantId: current.variantId }
    if (canonical(identity) !== canonical(source ?? null)) throw new TypeError("Mismatched Variant target.")
  }
  if (selection) {
    if (!source || !("matrix" in source)) throw new TypeError("Missing Matrix target.")
    distinct(selection.scopeVariants, "selected cell ID")
    if (source.variantId && !selection.scopeVariants.includes(source.variantId))
      throw new TypeError("Target cell outside selected scope.")
  }
  if (live) {
    const active: Scope = { surface, revision, ...(source && { target: source }) }
    if (diff && live.side) {
      active.side = live.side
      active.target = live.side === "A" ? diff.a : diff.b
    }
    validateScope(live, active)
  }
  return result
}
