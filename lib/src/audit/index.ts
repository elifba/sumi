export { check, policy, composePolicies, isPolicy } from "./policy.js"
export { verify, verifySet, type Report } from "./verify.js"
export { repair } from "./repair.js"
export type { Patch } from "../matrix/check.js"
export { decodeChecks } from "./check/index.js"
export { diff, checkLocks, MissingBaselineError, type Side } from "./diff/index.js"
export { decodeDiff, type SemanticDiff, type LockViolation } from "./diff/schema.js"
export {
  builtin,
  withinCanvas,
  noFill,
  duplicateSegments,
  minStroke,
  maxStroke,
  minMargin,
  maxTravel,
  noOverlap,
  noOcclusion,
  hierarchy,
  minContrast,
} from "./builtin.js"
export type { Check, SceneCheck, Finding, Policy, Inspection, CellInspection } from "../matrix/check.js"
