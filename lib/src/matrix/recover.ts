import { decode, finite, list } from "../core/codec.js"
import type { Scene } from "../scene/index.js"
import { trimSize } from "../scene/transform.js"
import { matches } from "../scene/selector.js"
import type { SceneCheck } from "./check.js"
import { param, type Schema, type Values } from "./param.js"

type Direction = "x" | "y"
type Source = { scene: Scene; selector: string } | { spanMm: number; spanPx: number; centersPx: readonly number[] }
const limit = 10000

function measure(scene: Scene, selector: string, axis: Direction) {
  const size = trimSize(scene.canvas)
  const spanMm = axis === "x" ? size.width : size.height
  const nodes = scene.select(selector)
  const members = nodes.map(({ stableKey, geometryBboxMm: box }) => ({
    stableKey,
    centerMm: box && (axis === "x" ? box.x + box.w / 2 : box.y + box.h / 2),
  }))
  return { spanMm, members, empty: nodes.some((node) => !node.geometryBboxMm && node.bboxKind.geometry !== "unknown") }
}

function raster({ spanMm, spanPx, centersPx }: Exclude<Source, { scene: Scene }>) {
  if (!Number.isFinite(spanPx) || spanPx <= 0) throw new RangeError("Expected a calibrated pixel span.")
  if (!Array.isArray(centersPx) || centersPx.length > limit) throw new RangeError("Expected up to 10000 centers.")
  const members = decode(list(finite), centersPx).map((pixel, index) => ({
    index,
    centerMm: (pixel / spanPx) * spanMm,
  }))
  return { spanMm, members }
}

export function recoverSpacing(source: Source, axis: Direction) {
  if (axis !== "x" && axis !== "y") throw new TypeError("Expected axis x or y.")
  const { spanMm, members } = "scene" in source ? measure(source.scene, source.selector, axis) : raster(source)
  if (!Number.isFinite(spanMm) || spanMm <= 0 || members.length < 3 || members.length > limit)
    throw new RangeError("Select 3 to 10000 centers on a positive span.")
  const sorted = members
    .map((member) => {
      const { centerMm } = member
      if (centerMm === null) throw new RangeError("Unknown center position.")
      if (!Number.isFinite(centerMm) || centerMm < 0 || centerMm > spanMm)
        throw new RangeError("Center outside the sheet.")
      return { ...member, centerMm }
    })
    .toSorted((a, b) => a.centerMm - b.centerMm)
  const first = sorted[0]?.centerMm,
    last = sorted.at(-1)?.centerMm
  if (first === undefined || last === undefined || sorted.some((item, i) => item.centerMm === sorted[i - 1]?.centerMm))
    throw new RangeError("Use distinct centers.")
  const start = first
  const count = sorted.length
  const pitchMm = (last - first) / (count - 1)
  const margins = first + (spanMm - last)
  const observations = Object.freeze(
    sorted.map((member, i) => Object.freeze({ ...member, residualMm: member.centerMm - (first + i * pitchMm) })),
  )

  function proposal<S extends Schema & { span: ReturnType<typeof param.mm> }>(
    fixed: "count" | "pitch",
    selector: string,
    toleranceMm: number,
    params: S,
    layout: (values: Values<S>) => number[],
  ) {
    matches(selector)
    if (
      !Number.isFinite(toleranceMm) ||
      toleranceMm < 0 ||
      observations.some((item) => Math.abs(item.residualMm) > toleranceMm)
    )
      throw new RangeError("The centers do not fit the requested tolerance.")

    const check: SceneCheck<Values<S>> = {
      id: "spacing",
      scope: "scene",
      title: "Preserve the selected spacing rule",
      thresholds: { axis, selector, fixed, toleranceMm },
      run({ scene, params: values }) {
        const actual = measure(scene, selector, axis)
        const targets = actual.members.map((item) => item.stableKey)
        const measured = { value: null, unit: "mm" }
        let expected: number[]
        try {
          expected = layout(values)
        } catch (error) {
          if (!(error instanceof RangeError)) throw error
          return { status: "fail", targets, measured, detail: error.message }
        }
        if (targets.length !== expected.length)
          return { status: "fail", targets, measured, detail: "Unexpected mark count." }
        if (actual.empty) return { status: "fail", targets, measured, detail: "Empty mark." }
        const positions: number[] = []
        for (const { centerMm } of actual.members) {
          if (centerMm === null) return { status: "needs-dom", targets, measured, detail: "Unknown center position." }
          positions.push(centerMm)
        }
        positions.sort((a, b) => a - b)
        const error = expected.reduce(
          (max, x, i) => Math.max(max, Math.abs((positions[i] ?? Infinity) - x)),
          Math.abs(actual.spanMm - values.span),
        )
        return {
          status: error <= toleranceMm ? "pass" : "fail",
          targets,
          measured: { value: error, unit: "mm" },
          detail: "Maximum span or center error.",
        }
      },
    }
    return { params, centers: layout, checks: [check] }
  }
  function row(span: number, n: number, pitch: number, toleranceMm: number) {
    if (
      !Number.isFinite(span) ||
      span <= margins ||
      !(pitch > 0) ||
      !Number.isSafeInteger(n) ||
      n < 2 ||
      n > limit ||
      Math.abs((n - 1) * pitch - (span - margins)) > toleranceMm
    )
      throw new RangeError("The row must fit both end margins.")
    return Array.from({ length: n }, (_, i) => start + i * pitch)
  }
  const span = param.mm(spanMm)
  return {
    axis,
    spanMm,
    pitchMm,
    members: observations,
    fixedCount(selector: string, toleranceMm = 0.01) {
      return proposal(
        "count",
        selector,
        toleranceMm,
        { span, count: param.int(count, [2, limit]) },
        ({ span: width, count: n }) => row(width, n, (width - margins) / (n - 1), toleranceMm),
      )
    },
    fixedPitch(selector: string, toleranceMm = 0.01) {
      return proposal("pitch", selector, toleranceMm, { span, pitch: param.mm(pitchMm) }, ({ span: width, pitch }) =>
        row(width, Math.round((width - margins) / pitch) + 1, pitch, toleranceMm),
      )
    },
  }
}
