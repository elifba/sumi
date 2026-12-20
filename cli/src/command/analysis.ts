import { inspectScene, parameters, type Scene } from "moyo"
import { verify } from "moyo/audit"
import { detail, Failure } from "../error.js"
import { numeric } from "../parse.js"
import type { Prepared } from "./render.js"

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
      if (typeof current !== "number" || field.kind === "bool" || field.kind === "enum" || field.kind === "paper")
        continue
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
  const match = /^sweep\(\s*([^,()\s]+)\s*,\s*([^,()]+)\s*,\s*([^,()]+)\)$/.exec(query)
  const [, param, range, increment] = match ?? []
  const parts = range?.split("..").map((s) => s.trim()) ?? []
  const lo = numeric(parts[0]),
    hi = numeric(parts[1]),
    step = numeric(increment?.trim())
  if (
    !param ||
    typeof values[param] !== "number" ||
    parts.length !== 2 ||
    ![lo, hi, step].every(Number.isFinite) ||
    step <= 0 ||
    hi < lo
  )
    throw new TypeError("Use sweep(param, low..high, step) with a positive step.")
  const span = (hi - lo) / step
  const tolerance = 8 * Number.EPSILON * Math.max(1, span)
  if (span + tolerance >= limit) throw new RangeError("A sweep accepts at most 1000 samples.")
  for (let i = 0; i <= span + tolerance; i++) {
    const value = i && Math.abs(i - span) <= tolerance ? hi : lo + i * step
    if (i && value <= (trials.at(-1)?.value ?? lo)) throw new RangeError("Increase the sweep step.")
    parameters(schema, { [param]: value })
    trials.push({ param, value })
  }
  return trials
}

export function assessment(source: Prepared | undefined, scene: Scene) {
  const { params, style } = source?.selection ?? { params: {}, style: {} }
  try {
    return verify(
      { params, style, scene },
      { checks: source?.checks ?? [], ...(source?.policy && { policy: source.policy }) },
    )
  } catch (error) {
    throw new Failure("invalid-input", detail(error))
  }
}

export async function analyze(source: Prepared, query: string, signal?: AbortSignal) {
  const result = []
  const trials = samples(source, query)
  const baseline = inspectScene(source.tree)
  const { findings, uncertifiedChecks } = assessment(source, baseline)
  const failed = new Set(findings.filter((item) => item.status === "fail").map((item) => item.id))
  for (const { param, value } of trials) {
    signal?.throwIfAborted()
    const base = source.selection.params[param]
    const trial = base === value ? source : await source.revise({ params: { [param]: value } })
    const scene = trial === source ? baseline : inspectScene(trial.tree)
    const current = trial === source ? findings : assessment(trial, scene).findings
    const newFailures = current.filter((item) => item.status === "fail" && !failed.has(item.id))
    const unresolved = current.filter((item) => item.status === "needs-dom").map((item) => item.checkId)
    const root = scene.nodes[0]
    result.push({
      param,
      base,
      value,
      geometryChanged: trial.provenance.geometryHash !== source.provenance.geometryHash,
      styleChanged: trial.provenance.styleHash !== source.provenance.styleHash,
      geometryBboxMm: root?.geometryBboxMm,
      inkBboxMm: root?.inkBboxMm,
      bboxKind: root?.bboxKind,
      newFailures,
      unresolved,
      uncertifiedChecks,
    })
  }
  return result
}
