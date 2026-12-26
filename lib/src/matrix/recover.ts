import { decode, finite, list } from "../core/codec.js"
import type { Scene } from "../scene/index.js"
import { trimSize } from "../scene/transform.js"
import { matches } from "../scene/selector.js"
import type { SceneCheck } from "./check.js"
import { param, type Schema, type Values } from "./param.js"

type Direction = "x" | "y"
type Input = { scene: Scene; selector: string } | { spanMm: number; spanPx: number; centersPx: readonly number[] }
const limit = 10000

function measure(scene: Scene, selector: string, axis: Direction) {
  const size = trimSize(scene.canvas)
  const span = axis === "x" ? size.width : size.height
  const nodes = scene.select(selector)
  const members = nodes.map(({ stableKey, geometryBounds: box }) => ({
    stableKey,
    center: box && (axis === "x" ? box.x + box.width / 2 : box.y + box.height / 2),
  }))
  return { span, members, empty: nodes.some((node) => !node.geometryBounds && node.boundsKind.geometry !== "unknown") }
}

function raster({ spanMm, spanPx, centersPx }: Exclude<Input, { scene: Scene }>) {
  if (!Number.isFinite(spanPx) || spanPx <= 0) throw new RangeError("Expected a calibrated pixel span.")
  if (!Array.isArray(centersPx) || centersPx.length > limit) throw new RangeError("Expected up to 10000 centers.")
  const members = decode(list(finite), centersPx).map((pixel, index) => ({
    index,
    center: (pixel / spanPx) * spanMm,
  }))
  return { span: spanMm, members }
}

export function recoverSpacing(source: Input, axis: Direction) {
  if (axis !== "x" && axis !== "y") throw new TypeError("Expected axis x or y.")
  const { span, members } = "scene" in source ? measure(source.scene, source.selector, axis) : raster(source)
  if (!Number.isFinite(span) || span <= 0 || members.length < 3 || members.length > limit)
    throw new RangeError("Select 3 to 10000 centers on a positive span.")
  const sorted = members
    .map((member) => {
      const { center } = member
      if (center === null) throw new RangeError("Unknown center position.")
      if (!Number.isFinite(center) || center < 0 || center > span) throw new RangeError("Center outside the sheet.")
      return { ...member, center }
    })
    .toSorted((a, b) => a.center - b.center)
  const first = sorted[0]?.center,
    last = sorted.at(-1)?.center
  if (first === undefined || last === undefined || sorted.some((item, i) => item.center === sorted[i - 1]?.center))
    throw new RangeError("Use distinct centers.")
  const start = first
  const count = sorted.length
  const pitch = (last - first) / (count - 1)
  const margins = first + (span - last)
  const observations = Object.freeze(
    sorted.map((member, i) => Object.freeze({ ...member, residual: member.center - (first + i * pitch) })),
  )

  function proposal<S extends Schema & { span: ReturnType<typeof param.mm> }>(
    fixed: "count" | "pitch",
    selector: string,
    tolerance: number,
    params: S,
    layout: (values: Values<S>) => number[],
  ) {
    matches(selector)
    if (
      !Number.isFinite(tolerance) ||
      tolerance < 0 ||
      observations.some((item) => Math.abs(item.residual) > tolerance)
    )
      throw new RangeError("The centers do not fit the requested tolerance.")

    const check: SceneCheck<Values<S>> = {
      id: "spacing",
      scope: "scene",
      title: "Preserve the selected spacing rule",
      thresholds: { axis, selector, fixed, tolerance },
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
        for (const { center } of actual.members) {
          if (center === null) return { status: "needs-dom", targets, measured, detail: "Unknown center position." }
          positions.push(center)
        }
        positions.sort((a, b) => a - b)
        const error = expected.reduce(
          (max, x, i) => Math.max(max, Math.abs((positions[i] ?? Infinity) - x)),
          Math.abs(actual.span - values.span),
        )
        return {
          status: error <= tolerance ? "pass" : "fail",
          targets,
          measured: { value: error, unit: "mm" },
          detail: "Maximum span or center error.",
        }
      },
    }
    return { params, centers: layout, checks: [check] }
  }
  function row(targetSpan: number, n: number, step: number, tolerance: number) {
    if (
      !Number.isFinite(targetSpan) ||
      targetSpan <= margins ||
      !(step > 0) ||
      !Number.isSafeInteger(n) ||
      n < 2 ||
      n > limit ||
      Math.abs((n - 1) * step - (targetSpan - margins)) > tolerance
    )
      throw new RangeError("The row must fit both end margins.")
    return Array.from({ length: n }, (_, i) => start + i * step)
  }
  const spanParam = param.mm(span)
  return {
    unit: "mm" as const,
    axis,
    span,
    pitch,
    members: observations,
    fixedCount(selector: string, tolerance = 0.01) {
      return proposal(
        "count",
        selector,
        tolerance,
        { span: spanParam, count: param.int(count, [2, limit]) },
        ({ span: width, count: n }) => row(width, n, (width - margins) / (n - 1), tolerance),
      )
    },
    fixedPitch(selector: string, tolerance = 0.01) {
      return proposal(
        "pitch",
        selector,
        tolerance,
        { span: spanParam, pitch: param.mm(pitch) },
        ({ span: width, pitch: step }) => row(width, Math.round((width - margins) / step) + 1, step, tolerance),
      )
    },
  }
}
