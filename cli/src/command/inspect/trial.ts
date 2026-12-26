import { M, Scene, resolveParams } from "@elifba/sumi"
import { isNumericParam } from "@elifba/sumi/matrix"
import { verify } from "@elifba/sumi/audit"
import { detail, Failure } from "../../error.js"
import { numeric } from "../../parse.js"
import type { Prepared } from "../../prepare.js"

type Sample = { param: string; value: number }
const limit = 1000

function samples({ schema, selection }: Prepared, query: string): Sample[] {
  const values = selection.params
  const trials: Sample[] = []
  const sensitivity = /^sensitivity\(\s*([^,()\s]*)\s*\)$/.exec(query)
  if (sensitivity) {
    for (const [param, field] of Object.entries(schema)) {
      if (sensitivity[1] && sensitivity[1] !== param) continue
      const current = values[param]
      if (typeof current !== "number" || !isNumericParam(field)) continue
      if (field.choices) {
        const sorted = field.choices.toSorted((a, b) => a - b)
        const value = sorted.find((n) => n > current) ?? sorted.at(-2)
        if (value !== undefined) trials.push({ param, value })
        continue
      }
      const step = field.step ?? (field.kind === "int" ? 1 : Math.max(1, Math.abs(current)) / 100)
      const [lo, hi] =
        field.range ??
        (field.kind === "int"
          ? [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]
          : [-Number.MAX_VALUE, Number.MAX_VALUE])
      const upper = field.kind === "int" ? Math.floor(hi) : hi
      const lower = field.kind === "int" ? Math.ceil(lo) : lo
      const value = current < upper ? Math.min(current + step, upper) : Math.max(current - step, lower)
      if (value !== current) trials.push({ param, value })
    }
    if (!trials.length || trials.length > limit) throw new RangeError("Expected 1 to 1000 variable numeric Params.")
    return trials
  }
  const match = /^scan\(\s*([^,()\s]+)\s*,\s*([^,()]+)\s*,\s*([^,()]+)\)$/.exec(query)
  const [, param, range, increment] = match ?? []
  const parts = range?.split("..").map((s) => s.trim()) ?? []
  const lo = numeric(parts[0]),
    hi = numeric(parts[1]),
    step = numeric(increment?.trim())
  if (
    !param ||
    typeof values[param] !== "number" ||
    range?.includes("...") ||
    parts.length !== 2 ||
    ![lo, hi, step].every(Number.isFinite) ||
    step <= 0 ||
    hi < lo
  )
    throw new TypeError("Use scan(param, low..high, step) with a positive step.")
  const field = schema[param]
  const choices = isNumericParam(field) ? field.choices : undefined
  for (const sample of M.steps(lo, hi, step, { limit })) {
    let value = sample
    // Recover a declared decimal choice after rounding in an intermediate step, such as 0.1 + 2 * 0.1.
    if (choices && sample !== lo && sample !== hi && !choices.includes(sample)) {
      const error = Math.min(step / 4, 2 * Number.EPSILON * Math.max(Math.abs(lo), Math.abs(sample), sample - lo))
      value = choices.find((n) => Math.abs(n - sample) <= error) ?? sample
    }
    if (value <= (trials.at(-1)?.value ?? -Infinity)) throw new RangeError("Increase the scan step.")
    resolveParams(schema, { [param]: value })
    trials.push({ param, value })
  }
  return trials
}

export function assessment(source: Prepared | undefined, scene: Scene) {
  const { params, style, rules } = source?.selection ?? { params: {}, style: {}, rules: {} }
  try {
    return verify(
      { params, style, rules, scene },
      { checks: source?.checks ?? [], ...(source?.policy && { policy: source.policy }) },
    )
  } catch (error) {
    throw new Failure("invalid-input", detail(error))
  }
}

export async function analyze(source: Prepared, query: string, signal?: AbortSignal) {
  const result = []
  const trials = samples(source, query)
  const baseline = Scene(source.tree)
  const { findings, uncertifiedChecks } = assessment(source, baseline)
  const failed = new Set(findings.filter((item) => item.status === "fail").map((item) => item.id))
  for (const { param, value } of trials) {
    signal?.throwIfAborted()
    const base = source.selection.params[param]
    const trial = base === value ? source : await source.revise({ params: { [param]: value } })
    const scene = trial === source ? baseline : Scene(trial.tree)
    const current = trial === source ? findings : assessment(trial, scene).findings
    const newFailures = current.filter((item) => item.status === "fail" && !failed.has(item.id))
    const unresolved = current.filter((item) => item.status === "needs-dom").map((item) => item.checkId)
    const root = scene.nodes[0]
    result.push({
      unit: "mm",
      param,
      base,
      value,
      geometryChanged: trial.provenance.geometryHash !== source.provenance.geometryHash,
      styleChanged: trial.provenance.styleHash !== source.provenance.styleHash,
      geometryBounds: root?.geometryBounds,
      inkBounds: root?.inkBounds,
      boundsKind: root?.boundsKind,
      newFailures,
      unresolved,
      uncertifiedChecks,
    })
  }
  return result
}
