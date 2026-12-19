import { decode, finite, index, list, name, object, oneOf, type Decoded, type Guard } from "../core/codec.js";
import type { Result, SceneCheck } from "../matrix/check.js";
import type { Scene } from "../scene/index.js";
import { matches } from "../scene/measure.js";

const fixed = object({ kind: oneOf("fixed"), keys: list(name) });
const group = object({ kind: oneOf("group"), selector: name }, { minCount: index });
type Targets = Decoded<typeof fixed> | Decoded<typeof group>;
const selection: Guard<Targets> = (value, path): value is Targets =>
  typeof value === "object" && value !== null && "kind" in value && value.kind === "fixed"
    ? fixed(value, path)
    : group(value, path);
const fields = { id: name, title: name, targets: selection };
const toleranceMm: Guard<number> = (value, path): value is number => finite(value, path) && value >= 0;
const pitch = object({
  ...fields,
  relation: oneOf("perpendicularPitch"),
  basis: oneOf("centerline", "ink"),
  nominalMm: finite,
  toleranceMm,
});
const spacing = object({ ...fields, relation: oneOf("equalSpacing"), axis: oneOf("x", "y"), toleranceMm });
const clearance = object({
  ...fields,
  relation: oneOf("minInkClearance"),
  basis: oneOf("ink"),
  box: oneOf("inner", "trim", "bleed"),
  minMm: finite,
});
type Saved = Decoded<typeof pitch> | Decoded<typeof spacing> | Decoded<typeof clearance>;
const saved: Guard<Saved> = (value, path): value is Saved => {
  if (typeof value !== "object" || value === null || !("relation" in value)) return false;
  switch (value.relation) {
    case "perpendicularPitch":
      return pitch(value, path) && value.nominalMm > 0;
    case "equalSpacing":
      return spacing(value, path);
    case "minInkClearance":
      return clearance(value, path);
    default:
      return false;
  }
};
const file = object({ schemaVersion: oneOf("moyo.checks/1"), checks: list(saved) });
const minimum = { perpendicularPitch: 2, equalSpacing: 3, minInkClearance: 1 };

export function decodeChecks(value: unknown): readonly SceneCheck[] {
  const { checks } = decode(file, value);
  const ids = new Set<string>();
  return checks.map((entry) => {
    const { id, title, targets, ...criteria } = entry;
    if (ids.has(id)) throw new TypeError("Duplicate Check " + id + ".");
    ids.add(id);
    const count = minimum[entry.relation];
    if (targets.kind === "fixed") {
      if (new Set(targets.keys).size !== targets.keys.length || targets.keys.length < count)
        throw new TypeError("Expected distinct keys for " + id + ".");
    } else {
      matches(targets.selector);
      if ((targets.minCount ?? count) < count) throw new TypeError("Invalid minCount for " + id + ".");
    }
    const spec = {
      ...entry,
      targets: targets.kind === "fixed" ? { ...targets, keys: [...targets.keys] } : { ...targets },
    };
    return {
      id,
      title,
      scope: "scene",
      thresholds: { ...criteria, targets: spec.targets },
      run: ({ scene }) => evaluate(scene, spec),
    };
  });
}

function evaluate(scene: Scene, entry: Saved): Result {
  const { targets, relation } = entry;
  const nodes = scene.select(targets.kind === "fixed" ? targets.keys : targets.selector);
  const keys = nodes.map((node) => node.stableKey);
  const selected = targets.kind === "fixed" ? targets.keys : keys;
  function outcome(status: Result["status"], detail: string, value: Result["measured"]["value"] = null): Result {
    return { status, detail, targets: selected, measured: { value, unit: "mm" } };
  }
  const count = targets.kind === "fixed" ? targets.keys.length : (targets.minCount ?? minimum[relation]);
  if (keys.length < count || new Set(keys).size !== keys.length)
    return outcome("fail", "Missing or ambiguous target occurrences.");
  if (relation === "minInkClearance") {
    const values = scene.clearance(keys, entry.box, "ink");
    let min = Infinity;
    for (const value of values) {
      if (value === "needs-dom") return outcome("needs-dom", "Unknown ink bounds.");
      if (value !== null) min = Math.min(min, value);
    }
    if (!Number.isFinite(min)) return outcome("fail", "No ink to measure.");
    return outcome(min >= entry.minMm ? "pass" : "fail", "Minimum ink clearance to " + entry.box + ".", min);
  }
  if (nodes.some((node) => node.bboxKind.geometry === "unknown")) return outcome("needs-dom", "Unknown geometry.");
  try {
    if (relation === "equalSpacing") {
      const gaps = scene.spacing(keys, entry.axis);
      if (gaps === "needs-dom") return outcome("needs-dom", "Unknown center positions.");
      let min = Infinity,
        max = -Infinity;
      for (const gap of gaps) {
        min = Math.min(min, gap);
        max = Math.max(max, gap);
      }
      const range = max - min;
      return outcome(range <= entry.toleranceMm ? "pass" : "fail", "Range of successive gaps.", range);
    }
    const gaps = scene.pitch(keys, entry.basis);
    const pass = gaps.every((gap) => Math.abs(gap - entry.nominalMm) <= entry.toleranceMm);
    return outcome(pass ? "pass" : "fail", "Successive perpendicular gaps.", gaps);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    if (
      relation === "perpendicularPitch" &&
      entry.basis === "ink" &&
      nodes.some((node) => node.bboxKind.stroke === "unknown")
    )
      return outcome("needs-dom", "Unknown stroke width.");
    return outcome("fail", error.message);
  }
}
