export { edits as styleEdits, type References } from "./appearance.js"
export { color } from "./color.js"
export { drawing, isParametric, withOverrides, type Drawing } from "./drawing.js"
export {
  mm,
  cm,
  inch,
  pt,
  px,
  deg,
  rad,
  int,
  num,
  percent,
  bool,
  choice,
  choices,
  paper,
  text,
  font,
  point,
  displacement as vector,
  size,
  rect,
  ratio,
  range,
  margin,
  numbers as list,
  isNumeric,
  param,
  parameters,
  type Param,
} from "./param.js"
export type { HandleProps, DragEvent } from "./handle.js"
export { inputCheck } from "./check.js"
export type { Check, SceneCheck, Finding, Policy, Inspection, CellInspection } from "./check.js"
export { solveHandle } from "./solver.js"
export { decodeVariant, decodeProvenance, type Variant, type Provenance } from "./schema.js"
export {
  axis,
  matrix,
  rule,
  isMatrix,
  type Matrix,
  type Selection,
  type Axis,
  type ExpandedAxis,
  type Rule,
  type Cell,
} from "./expand.js"
export { recoverSpacing } from "./recover.js"
