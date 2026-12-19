export { check, policy, composePolicies, isPolicy } from "./policy.js";
export { verify, verifySet, type Report } from "./verify.js";
export { decodeChecks } from "./saved.js";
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
  hierarchy,
  minContrast,
} from "./builtin.js";
export type { Check, SceneCheck, Finding, Policy, Inspection, CellInspection } from "../matrix/check.js";
