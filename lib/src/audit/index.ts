import { check, policy as createPolicy, composePolicies, isPolicy } from "./policy.js"
import {
  presets,
  withinCanvas,
  noFill,
  noDuplicates,
  minStroke,
  maxStroke,
  minMargin,
  maxTravel,
  noOverlap,
  noOcclusion,
  hierarchy,
  minContrast,
} from "./builtin.js"
import type { Check, SceneCheck, Finding, Policy, Inspection, CellInspection } from "../matrix/check.js"

export type PolicyBuilder = ((checks: readonly Check[]) => Policy) & {
  readonly compose: (...sources: readonly Policy[]) => Policy
  readonly print: Policy
  readonly laser: Policy
  readonly plotter: Policy
}

export const policy: PolicyBuilder = Object.assign(createPolicy, {
  compose: composePolicies,
  print: presets.print,
  laser: presets.laser,
  plotter: presets.plotter,
})

export { check, isPolicy }
export { verify, verifySet, type Report } from "./verify.js"
export { repair } from "./repair.js"
export type { Patch } from "../matrix/check.js"
export { decodeChecks } from "./check/index.js"
export { diff, checkLocks, BaselineError, type Side } from "./diff/index.js"
export { decodeDiff, type SemanticDiff, type LockViolation } from "./diff/schema.js"
export {
  withinCanvas,
  noFill,
  noDuplicates,
  minStroke,
  maxStroke,
  minMargin,
  maxTravel,
  noOverlap,
  noOcclusion,
  hierarchy,
  minContrast,
}
export type { Check, SceneCheck, Finding, Policy, Inspection, CellInspection }
