import {
  decode,
  dictionary,
  digest,
  finite,
  flag,
  index,
  list,
  name,
  nullable,
  object,
  oneOf,
  text,
  type Decoded,
  type Guard,
} from "../core/codec.js"
import { declarations } from "../core/style.js"
import { tagName } from "../core/vocabulary.js"

const path: Guard<string> = (value, key): value is string =>
  name(value, key) && !/^(?:\/|[a-zA-Z]:\/)/.test(value) && !value.includes("\0") && !value.includes("\\")
export const variantId: Guard<string> = (value, key): value is string => name(value, key) && !/[\s#/]/.test(value)
const precision: Guard<number> = (value, key): value is number => index(value, key) && value <= 100
const positive: Guard<number> = (value, key): value is number => finite(value, key) && value > 0
export const customPaper = object({
  width: positive,
  height: positive,
  unit: oneOf("mm", "cm", "in", "pt", "px"),
  name,
})
type Value = number | boolean | string | Decoded<typeof customPaper> | readonly string[] | readonly number[]
export const parameter: Guard<Value> = (value, key): value is Value =>
  finite(value, key) ||
  flag(value, key) ||
  text(value, key) ||
  (Array.isArray(value)
    ? (typeof value[0] === "string" ? list(name) : list(finite))(value, key)
    : customPaper(value, key))
const pattern = oneOf("solid", "dashed", "dotted")
const lengths = list(finite)
type Dash = Decoded<typeof pattern> | readonly number[]
const dash: Guard<Dash> = (value, key): value is Dash => pattern(value, key) || lengths(value, key)
const paint = object(
  {},
  {
    fill: text,
    stroke: text,
    fillOpacity: finite,
    strokeOpacity: finite,
    strokeWidth: finite,
    strokeLinecap: oneOf("butt", "round", "square"),
    strokeLinejoin: oneOf("miter", "round", "bevel"),
    dash,
    opacity: finite,
    visible: flag,
  },
)

const drawing = { drawing: path }
const cell = { matrix: path, variantId }
const evidence = { inputsSha256: digest, geometryHash: digest, styleHash: digest, sumiVersion: name }
const source = { sourceSha256: digest }
const drawingProvenance = object({ ...drawing, ...evidence }, source)
const cellProvenance = object({ ...cell, ...evidence, renderOrderIndex: index }, source)
export type Provenance = Decoded<typeof drawingProvenance> | Decoded<typeof cellProvenance>

function fromMatrix(value: unknown): boolean {
  return typeof value === "object" && value !== null && Object.hasOwn(value, "matrix")
}
export function decodeProvenance(value: unknown): Provenance {
  return fromMatrix(value) ? decode(cellProvenance, value) : decode(drawingProvenance, value)
}

const editable = { params: dictionary(parameter), profile: nullable(name), style: dictionary(paint) }
export const patch = object({}, editable)
const fields = {
  schemaVersion: oneOf("sumi.variant/1"),
  precision,
  params: dictionary(parameter),
  profile: nullable(name),
  style: dictionary(paint),
}
const scalar: Guard<number | string | boolean> = (v, k): v is number | string | boolean =>
  finite(v, k) || text(v, k) || flag(v, k)
export const localPatch = object({}, { ...editable, named: dictionary(scalar) })
const extended = { ...fields, schemaVersion: oneOf("sumi.variant/2"), named: dictionary(scalar) }
const current = object({ ...extended, ...drawing, provenance: drawingProvenance })
const currentMember = object({ ...extended, ...cell, provenance: cellProvenance })
const single = object({ ...fields, ...drawing, provenance: drawingProvenance })
const member = object({ ...fields, ...cell, provenance: cellProvenance })
export type Variant =
  | Decoded<typeof single>
  | Decoded<typeof member>
  | Decoded<typeof current>
  | Decoded<typeof currentMember>

export function decodeVariant(value: unknown): Variant {
  const next =
    typeof value === "object" &&
    value !== null &&
    Object.getOwnPropertyDescriptor(value, "schemaVersion")?.value === "sumi.variant/2"
  const result = next
    ? fromMatrix(value)
      ? decode(currentMember, value)
      : decode(current, value)
    : fromMatrix(value)
      ? decode(member, value)
      : decode(single, value)
  if (!next && Object.values(result.params).some((v) => Array.isArray(v) || (typeof v === "string" && !v.trim())))
    throw new TypeError("Expected Variant 2 for compound or empty Params.")
  if (
    "matrix" in result
      ? result.matrix !== result.provenance.matrix || result.variantId !== result.provenance.variantId
      : result.drawing !== result.provenance.drawing
  )
    throw new TypeError("Variant and Provenance sources differ.")
  validateStyle(result.style, result.precision)
  return result
}

export function validateStyle(style: Variant["style"], digits: number): void {
  for (const [selector, block] of Object.entries(style)) {
    if (!tagName(selector) && !/^[.#][a-zA-Z_][\w-]*$/.test(selector)) throw new TypeError("Invalid Variant selector.")
    declarations(block, digits)
  }
}
