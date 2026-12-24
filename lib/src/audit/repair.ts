import { combine } from "../matrix/patch.js"
import { canonical } from "../core/codec.js"
import type { Check, Finding, Patch } from "../matrix/check.js"
import type { Provenance } from "../matrix/schema.js"

type Cell = {
  id: string
  checks: readonly Check[]
  findings: readonly Finding[]
  provenance: Provenance
}
type Review = {
  cells: readonly Cell[]
  setFindings: readonly Finding[]
  complete: boolean
}
type Suggestion = NonNullable<Finding["suggest"]>[number]
type Candidate = { index: number; finding: Finding; suggestion: Suggestion }

function writes(cells: Review["cells"], candidates: readonly Candidate[], shared: boolean) {
  const edits = candidates.map(({ index, finding, suggestion }) => {
    const owner = cells[index]
    const ids = owner ? [owner.id] : Array.from(new Set(finding.targets.map((target) => target.split(/[#/]/, 1)[0])))
    return { variantId: ids.length === 1 ? ids[0] : undefined, patch: suggestion.patch }
  })
  return combine(
    cells.map((cell) => cell.id),
    edits,
    shared,
  )
}

function covered(original: readonly Finding[], results: readonly Finding[]) {
  return (
    original.length === results.length &&
    results.every((f, i) => {
      const prior = original[i]
      return (
        prior?.checkId === f.checkId &&
        f.status !== "needs-dom" &&
        (f.status !== "fail" || (prior.status === "fail" && prior.id === f.id))
      )
    })
  )
}

function proves(before: Review, after: Review, candidates: readonly Candidate[]) {
  if (!after.complete || before.cells.length !== after.cells.length) return false
  if (!covered(before.setFindings, after.setFindings)) return false
  let changed = false
  for (const [i, cell] of after.cells.entries()) {
    const prior = before.cells[i]
    if (
      !prior ||
      prior.id !== cell.id ||
      prior.provenance.sourceSha256 !== cell.provenance.sourceSha256 ||
      prior.provenance.sumiVersion !== cell.provenance.sumiVersion ||
      !cell.provenance.geometryHash ||
      !cell.provenance.styleHash ||
      !covered(prior.findings, cell.findings)
    )
      return false
    changed ||= prior.provenance.inputsSha256 !== cell.provenance.inputsSha256
  }
  return (
    changed &&
    candidates.every(({ index, finding }) => {
      const current = (after.cells[index]?.findings ?? after.setFindings).find((f) => f.checkId === finding.checkId)
      if (!current) return false
      if (current.status === "pass") return true
      const check = before.cells[Math.max(0, index)]?.checks.find((item) => item.id === finding.checkId)
      const a = finding.measured,
        b = current.measured
      return (
        current.id === finding.id &&
        a.value !== null &&
        b.value !== null &&
        a.unit === b.unit &&
        canonical(a.value) !== canonical(b.value) &&
        check?.improves?.(a, b) === true
      )
    })
  )
}

export async function repair<T extends Review>(
  initial: T,
  apply: (patches: ReadonlyMap<string, Patch>) => Promise<T>,
  shared = false,
) {
  const candidates: Candidate[] = []
  const safe = new Set<Suggestion>()
  if (!initial.cells.length || new Set(initial.cells.map((cell) => cell.id)).size !== initial.cells.length)
    throw new TypeError("Expected distinct repair targets.")
  async function trial(entries: Candidate[]) {
    const state = await apply(writes(initial.cells, entries, shared))
    if (!proves(initial, state, entries)) throw new Error("The repair did not pass all Checks and Locks.")
    return state
  }
  async function collect(findings: readonly Finding[], index: number) {
    for (const finding of findings) {
      if (finding.status !== "fail" && finding.status !== "warn") continue
      let selected = false
      for (const suggestion of finding.suggest ?? []) {
        const entry = { index, finding, suggestion }
        try {
          await trial([entry])
        } catch {
          continue
        }
        if (!selected) candidates.push(entry)
        selected = true
        safe.add(suggestion)
      }
    }
  }
  for (const [index, cell] of initial.cells.entries()) await collect(cell.findings, index)
  await collect(initial.setFindings, -1)
  if (!candidates.length) return { state: initial, patched: false, safe }
  try {
    return { state: await trial(candidates), patched: true, safe }
  } catch (error) {
    return {
      state: initial,
      patched: false,
      safe,
      rejection: error instanceof Error ? error.message : "Combined repair failed.",
    }
  }
}
