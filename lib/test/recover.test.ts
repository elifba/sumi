import assert from "node:assert/strict"
import { test } from "node:test"
import { Canvas, SVG, drawing, element, Scene, parameters, recoverSpacing, solveHandle } from "@roktas/sumi"
import { evaluate } from "@roktas/sumi/derender"
import { verify } from "@roktas/sumi/audit"

const positions = [10, 30, 50, 70, 90]
function lines(centers: number[]) {
  return centers.map((x) => element("line", { class: "guide", x1: x, x2: x, y1: 1, y2: 19, stroke: "black" }))
}

test("An SVG row supports two distinct spacing rules and an interactive span change", () => {
  const marks = positions.toReversed().map((x) => `<line class="mark" x1="${2 * x}" x2="${2 * x}" y2="40"/>`)
  const scene = Scene(evaluate(`<svg width="100mm" height="20mm" viewBox="0 0 200 40">${marks.join("")}</svg>`))
  const recovered = recoverSpacing({ scene, selector: ".mark" }, "x")
  assert.equal(recovered.pitchMm, 20)
  assert.deepEqual(
    recovered.members.map((item) => item.centerMm),
    positions,
  )
  const fixed = recovered.fixedCount(".guide")
  const sheet = drawing({
    params: fixed.params,
    checks: fixed.checks,
    render(values, { Handle }) {
      return SVG({
        canvas: Canvas({ width: values.span, height: 20 }),
        children: [
          ...lines(fixed.centers(values)),
          Handle({ id: "edge", at: { x: values.span, y: 10 }, vary: ["span"] }),
        ],
      })
    },
  })
  const params = parameters(sheet.params)
  const next = solveHandle(
    { drawing: sheet, revision: "one" },
    "edge",
    { x: 140, y: 10 },
    { ptrMm: { x: 100, y: 10 }, params },
  )
  assert.equal(next.status, "ok")
  assert.deepEqual(fixed.centers(next.params), [10, 40, 70, 100, 130])
  for (const values of [params, next.params]) {
    const input = { scene: Scene(sheet(values)), params: values, style: {} }
    assert.equal(verify(input, { checks: sheet.checks }).findings[0]?.status, "pass")
  }
  const pitch = recovered.fixedPitch(".guide")
  const second = drawing({
    ...pitch,
    render(values) {
      return SVG({ canvas: Canvas({ width: values.span, height: 20 }), children: lines(pitch.centers(values)) })
    },
  })
  for (const span of [100, 140]) {
    const values = parameters(second.params, { span })
    const output = Scene(second(values))
    const checks = second.checks
    assert.deepEqual(pitch.centers(values), span === 100 ? positions : [...positions, 110, 130])
    assert.equal(verify({ scene: output, params: values, style: {} }, { checks }).findings[0]?.status, "pass")
    if (span === 140)
      assert.equal(
        verify({ scene: Scene(sheet({ span })), params: values, style: {} }, { checks }).findings[0]?.status,
        "fail",
      )
  }
  assert.throws(() => second({ span: 135 }), /end margins/)
  const invalid = { scene: Scene(sheet()), params: parameters(second.params, { span: 135 }), style: {} }
  assert.equal(verify(invalid, { checks: second.checks }).findings[0]?.status, "fail")
})

test("Raster recovery retains point indices and shows residuals before a rule is chosen", () => {
  const data = { spanMm: 100, spanPx: 1000, centersPx: [900, 100, 300, 501, 700] }
  const result = recoverSpacing(data, "y")
  assert.ok(Math.abs((result.members[2]?.residualMm ?? 0) - 0.1) < 1e-10)
  assert.deepEqual(result.members[0], { index: 1, centerMm: 10, residualMm: 0 })
  assert.throws(() => result.fixedCount(".tick"), /tolerance/)
  const row = result.fixedPitch(".tick", 0.2)
  assert.deepEqual(row.centers(parameters(row.params)), positions)
  for (const centersPx of [
    [100, 100, 200],
    [100, 200, Infinity],
    [100, 200],
    [-1, 0, 1],
  ]) {
    assert.throws(() => recoverSpacing({ ...data, centersPx }, "x"))
  }
})
