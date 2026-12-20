import { canonical, decode, finite, list, name, nullable, object, oneOf, type Guard } from "../core/codec.js"
import type {
  CellInspection,
  Check,
  Declaration,
  Finding,
  Inspection,
  Policy,
  Result,
  SceneCheck,
} from "../matrix/check.js"
import { patch } from "../matrix/schema.js"
import { declaration } from "./policy.js"

const measurement: Guard<number | readonly number[]> = (value, path): value is number | readonly number[] =>
  finite(value, path) || list(finite)(value, path)
const result = object(
  {
    status: oneOf("pass", "warn", "fail", "needs-dom"),
    measured: object({ unit: name, value: nullable(measurement) }),
    targets: list(name),
    detail: name,
  },
  { suggest: list(object({ label: name, patch })), membership: object({ added: list(name), removed: list(name) }) },
)

function finding(item: Check, outcome: Result): Finding {
  const { suggest, ...fields } = decode(result, outcome, item.id)
  const { id: checkId, scope, title } = item
  const id = canonical([scope, checkId, fields.targets.toSorted()])
  return {
    id,
    checkId,
    scope,
    title,
    ...fields,
    ...(suggest && { suggest: suggest.map((entry) => ({ ...entry, safe: false })) }),
  }
}

export type Report = Readonly<{
  checks: readonly Declaration[]
  findings: readonly Finding[]
  relaxedFrom?: Policy["relaxedFrom"]
  uncertifiedChecks?: readonly string[]
}>

export function verify(
  input: Inspection,
  {
    policy,
    checks = [],
  }: {
    policy?: Policy
    checks?: readonly SceneCheck[]
  } = {},
): Report {
  const active: Check[] = [...checks, ...(policy?.checks ?? [])]
  const ids = new Set<string>()
  for (const { id } of active) {
    if (ids.has(id)) throw new TypeError("Duplicate Check " + id + ".")
    ids.add(id)
  }
  const findings: Finding[] = []
  const uncertifiedChecks: string[] = []
  const context = Object.freeze({ ...input })
  for (const item of active) {
    if (item.scope === "scene") findings.push(finding(item, item.run(context)))
    else uncertifiedChecks.push(item.id)
  }
  return {
    checks: active.map(declaration),
    findings,
    ...(policy?.relaxedFrom.length && { relaxedFrom: policy.relaxedFrom }),
    ...(uncertifiedChecks.length && { uncertifiedChecks }),
  }
}

export function verifySet(cells: readonly CellInspection[], policy: Policy): Finding[] {
  if (!cells.length || new Set(cells.map((cell) => cell.variantId)).size !== cells.length)
    throw new TypeError("Expected distinct Matrix cells.")
  const inputs = Object.freeze(cells.map((cell) => Object.freeze({ ...cell })))
  return policy.checks.flatMap((item) => (item.scope === "matrix" ? [finding(item, item.run(inputs))] : []))
}
