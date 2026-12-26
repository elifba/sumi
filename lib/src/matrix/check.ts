import type { Decoded, JSONValue } from "../core/codec.js"
import type { PaintRules } from "../core/index.js"
import type { Scene } from "../scene/index.js"
import type { Schema, Values } from "./param.js"
import type { patch } from "./schema.js"
import type { StyleValues } from "./style.js"

export type Inspection<P = Values<Schema>> = Readonly<{
  params: P
  scene: Scene
  style: StyleValues
  rules: PaintRules
}>
export type CellInspection = Inspection & Readonly<{ variantId: string; profile: string | null }>
export type Patch = Decoded<typeof patch>
type Suggestion = Readonly<{ label: string; patch: Patch }>

export type Result = Readonly<{
  status: "pass" | "warn" | "fail" | "needs-dom"
  measured: Readonly<{ value: number | readonly number[] | null; unit: string }>
  targets: readonly string[]
  detail: string
  membership?: Readonly<{ added: readonly string[]; removed: readonly string[] }>
  suggest?: readonly Suggestion[]
}>

export type Finding = Omit<Result, "suggest"> &
  Readonly<{
    id: string
    checkId: string
    scope: "scene" | "matrix"
    title: string
    suggest?: readonly (Suggestion & { readonly safe: boolean })[]
  }>

export type Declaration = Readonly<{
  id: string
  title: string
  scope: "scene" | "matrix"
  thresholds?: Readonly<Record<string, JSONValue>>
}>
type Criterion = { readonly improves?: (before: Result["measured"], after: Result["measured"]) => boolean }
export type SceneCheck<P = Values<Schema>> = Declaration &
  Criterion & {
    readonly scope: "scene"
    run(input: Inspection<P>): Result
  }
export function inputCheck<P>(id: string, title: string, evaluate: (params: P) => Result) {
  return Object.freeze({
    id,
    title,
    scope: "scene" as const,
    run: ({ params }: Pick<Inspection<P>, "params">) => evaluate(params),
    evaluate,
  })
}

export type Check =
  | SceneCheck
  | (Declaration &
      Criterion & {
        readonly scope: "matrix"
        run(cells: readonly CellInspection[]): Result
      })
export type Changes = Readonly<{ add?: readonly Check[]; override?: readonly Check[]; disable?: readonly string[] }>
export type Policy = Readonly<{
  checks: readonly Check[]
  relaxedFrom: readonly (Declaration & { operation: "override" | "disable" })[]
  extend: (changes: Changes) => Policy
}>
