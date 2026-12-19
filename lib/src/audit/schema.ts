import { decode, finite, flag, list, name, nullable, object, oneOf, text, type Decoded } from "../core/codec.js";
import { box } from "../scene/schema.js";

const delta = { stableKey: name, prevBboxMm: box, nextBboxMm: box };
const paint = object({ stroke: nullable(text), fill: nullable(text), strokeWidthMm: nullable(finite) });
const violation = object({
  target: name,
  reason: oneOf("moved", "geometry-changed", "removed", "style-changed", "ambiguous", "missing"),
});
const schema = object(
  {
    schemaVersion: oneOf("moyo.diff/1"),
    mode: oneOf("variant", "baseline", "sequence", "inkscape"),
    verdict: oneOf("lock-violation", "incomplete", "geometry-changed", "style-only", "identical"),
    sizeDiff: flag,
    lockViolations: list(violation),
    moved: list(object({ ...delta, dx: finite, dy: finite }, { detail: name })),
    geometryChanged: list(object({ ...delta, dw: finite, dh: finite, detail: name })),
    styleOnlyChanged: list(object({ ...delta, before: paint, after: paint })),
    added: list(object({ ...delta, prevBboxMm: absent })),
    removed: list(object({ ...delta, nextBboxMm: absent })),
    unchanged: list(object(delta)),
    unresolved: list(object({ ...delta, detail: name })),
  },
  { sameGeometry: flag, sameStyle: flag },
);

function absent(value: unknown): value is null {
  return value === null;
}

export type SemanticDiff = Decoded<typeof schema>;
export type LockViolation = Decoded<typeof violation>;

export function decodeDiff(value: unknown): SemanticDiff {
  const result = decode(schema, value);
  const keys = new Set<string>();
  for (const group of [
    result.moved,
    result.geometryChanged,
    result.styleOnlyChanged,
    result.added,
    result.removed,
    result.unchanged,
    result.unresolved,
  ]) {
    for (const { stableKey } of group) {
      if (keys.has(stableKey)) throw new TypeError("Duplicate delta for " + stableKey + ".");
      keys.add(stableKey);
    }
  }
  if ((result.verdict === "lock-violation") !== result.lockViolations.length > 0)
    throw new TypeError("Inconsistent Lock verdict.");
  if (result.unresolved.length && !result.lockViolations.length && result.verdict !== "incomplete")
    throw new TypeError("Expected incomplete coverage.");
  return result;
}
