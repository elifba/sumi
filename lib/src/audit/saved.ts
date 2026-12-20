import { decode, list, object, oneOf } from "../core/codec.js"
import type { Result, SceneCheck } from "../matrix/check.js"
import type { Scene } from "../scene/index.js"
import { constraint, minimum, type Saved } from "./constraint.js"

const file = object({ schemaVersion: oneOf("sumi.checks/1"), checks: list(constraint) })

export function decodeChecks(value: unknown): readonly SceneCheck[] {
  const { checks } = decode(file, value)
  const ids = new Set<string>()
  return checks.map((entry) => {
    const { id, title, targets, ...criteria } = entry
    if (ids.has(id)) throw new TypeError("Duplicate Check " + id + ".")
    ids.add(id)
    const spec = {
      ...entry,
      targets: targets.keys ? { ...targets, keys: [...targets.keys] } : { ...targets },
    }
    return {
      id,
      title,
      scope: "scene",
      thresholds: { ...criteria, targets: spec.targets },
      run: ({ scene }) => evaluate(scene, spec),
    }
  })
}

function evaluate(scene: Scene, entry: Saved): Result {
  const { targets, relation } = entry
  const nodes = scene.select(targets.kind === "fixed" ? targets.keys : targets.selector)
  const keys = nodes.map((node) => node.stableKey)
  const selected = targets.kind === "fixed" ? targets.keys : keys
  const current = new Set(keys)
  const approved = targets.keys && new Set(targets.keys)
  const membership = approved && {
    added: [...current].filter((key) => !approved.has(key)),
    removed: [...approved].filter((key) => !current.has(key)),
  }
  function outcome(status: Result["status"], detail: string, value: Result["measured"]["value"] = null): Result {
    return { status, detail, targets: selected, measured: { value, unit: "mm" }, ...(membership && { membership }) }
  }
  const count = targets.kind === "fixed" ? targets.keys.length : (targets.minCount ?? minimum[relation])
  if (keys.length < count || current.size !== keys.length)
    return outcome("fail", "Missing or ambiguous target occurrences.")
  if (relation === "minInkClearance") {
    const values = scene.clearance(keys, entry.box, "ink")
    let min = Infinity
    for (const value of values) {
      if (value === "needs-dom") return outcome("needs-dom", "Unknown ink bounds.")
      if (value !== null) min = Math.min(min, value)
    }
    if (!Number.isFinite(min)) return outcome("fail", "No ink to measure.")
    return outcome(min >= entry.minMm ? "pass" : "fail", "Minimum ink clearance to " + entry.box + ".", min)
  }
  if (nodes.some((node) => node.bboxKind.geometry === "unknown")) return outcome("needs-dom", "Unknown geometry.")
  try {
    if (relation === "equalSpacing") {
      const gaps = scene.spacing(keys, entry.axis)
      if (gaps === "needs-dom") return outcome("needs-dom", "Unknown center positions.")
      let min = Infinity,
        max = -Infinity
      for (const gap of gaps) {
        min = Math.min(min, gap)
        max = Math.max(max, gap)
      }
      const range = max - min
      return outcome(range <= entry.toleranceMm ? "pass" : "fail", "Range of successive gaps.", range)
    }
    const gaps = scene.pitch(keys, entry.basis)
    const pass = gaps.every((gap) => Math.abs(gap - entry.nominalMm) <= entry.toleranceMm)
    return outcome(pass ? "pass" : "fail", "Successive perpendicular gaps.", gaps)
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    if (
      relation === "perpendicularPitch" &&
      entry.basis === "ink" &&
      nodes.some((node) => node.bboxKind.stroke === "unknown")
    )
      return outcome("needs-dom", "Unknown stroke width.")
    return outcome("fail", error.message)
  }
}
