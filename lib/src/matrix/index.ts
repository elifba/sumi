export { color, resolveStyle, type StyleRefs, type StyleSchema, type StyleValues } from "./style.js"
export {
  SVG,
  isParametric,
  withOverrides,
  type ParametricDrawing,
  type Dimensions,
  type SVGProps,
  type Exclusion,
} from "./drawing.js"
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
  vector,
  size,
  rect,
  ratio,
  range,
  margin,
  numbers,
  isNumericParam,
  param,
  resolveParams,
  type Param,
} from "./param.js"
export type { HandleProps, DragEvent } from "./handle/index.js"
export { inputCheck } from "./check.js"
export type { Check, SceneCheck, Finding, Policy, Inspection, CellInspection } from "./check.js"
export { solveHandle } from "./handle/solve.js"
export { decodeVariant, decodeProvenance, type Variant, type Provenance } from "./schema.js"
export {
  axis,
  matrix,
  rule,
  isMatrix,
  type Matrix,
  type Selection,
  type Axis,
  type ExcludedRow,
  type ExpandedAxis,
  type Rule,
  type Cell,
  type Render,
} from "./expand.js"
export { recoverSpacing } from "./recover.js"
