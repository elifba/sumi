import assert from "node:assert/strict"
import { test } from "node:test"
import { Canvas, SVG, Scene, resolveParams, recoverSpacing, solveHandle } from "@elifba/sumi"
import { element } from "@elifba/sumi/core"
import { parse } from "@elifba/sumi/derender"
import { verify } from "@elifba/sumi/audit"

const positions = [10, 30, 50, 70, 90]
function lines(centers: number[]) {
  return centers.map((x) => element("line", { class: "guide", x1: x, x2: x, y1: 1, y2: 19, stroke: "black" }))
}

test("An SVG row supports two distinct spacing rules and an interactive span change", () => {
  const marks = positions.toReversed().map((x) => `<line class="mark" x1="${2 * x}" x2="${2 * x}" y2="40"/>`)
  const scene = Scene(parse(`<svg width="100mm" height="20mm" viewBox="0 0 200 40">${marks.join("")}</svg>`))
  const recovered = recoverSpacing({ scene, selector: ".mark" }, "x")
  assert.equal(recovered.pitch, 20)
  assert.deepEqual(
    recovered.members.map((item) => item.center),
    positions,
  )
  const fixed = recovered.fixedCount(".guide")
  const sheet = SVG(
    {
      params: fixed.params,
      checks: fixed.checks,
      canvas: (values) => Canvas({ width: values.span, height: 20 }),
    },
    (values, _s, { Handle }) => [
      ...lines(fixed.centers(values)),
      Handle({ id: "edge", at: { x: values.span, y: 10 }, vary: ["span"] }),
    ],
  )
  const params = resolveParams(sheet.params)
  const next = solveHandle(
    { drawing: sheet, revision: "one" },
    "edge",
    { x: 140, y: 10 },
    { pointer: { x: 100, y: 10 }, params },
  )
  assert.equal(next.status, "ok")
  assert.deepEqual(fixed.centers(next.params), [10, 40, 70, 100, 130])
  for (const values of [params, next.params]) {
    const input = { scene: Scene(sheet(values)), params: values, style: {}, rules: {} }
    assert.equal(verify(input, { checks: sheet.checks }).findings[0]?.status, "pass")
  }
  const pitch = recovered.fixedPitch(".guide")
  const second = SVG(
    {
      params: pitch.params,
      checks: pitch.checks,
      canvas: (values) => Canvas({ width: values.span, height: 20 }),
    },
    (values) => lines(pitch.centers(values)),
  )
  for (const span of [100, 140]) {
    const values = resolveParams(second.params, { span })
    const output = Scene(second(values))
    const checks = second.checks
    assert.deepEqual(pitch.centers(values), span === 100 ? positions : [...positions, 110, 130])
    assert.equal(
      verify({ scene: output, params: values, style: {}, rules: {} }, { checks }).findings[0]?.status,
      "pass",
    )
    if (span === 140)
      assert.equal(
        verify({ scene: Scene(sheet({ span })), params: values, style: {}, rules: {} }, { checks }).findings[0]?.status,
        "fail",
      )
  }
  assert.throws(() => second({ span: 135 }), /end margins/)
  const invalid = { scene: Scene(sheet()), params: resolveParams(second.params, { span: 135 }), style: {}, rules: {} }
  assert.equal(verify(invalid, { checks: second.checks }).findings[0]?.status, "fail")
})

test("Raster recovery retains point indices and shows residuals before a rule is chosen", () => {
  const data = { spanMm: 100, spanPx: 1000, centersPx: [900, 100, 300, 501, 700] }
  const result = recoverSpacing(data, "y")
  assert.ok(Math.abs((result.members[2]?.residual ?? 0) - 0.1) < 1e-10)
  assert.deepEqual(result.members[0], { index: 1, center: 10, residual: 0 })
  assert.throws(() => result.fixedCount(".tick"), /tolerance/)
  const row = result.fixedPitch(".tick", 0.2)
  assert.deepEqual(row.centers(resolveParams(row.params)), positions)
  for (const centersPx of [
    [100, 100, 200],
    [100, 200, Infinity],
    [100, 200],
    [-1, 0, 1],
  ]) {
    assert.throws(() => recoverSpacing({ ...data, centersPx }, "x"))
  }
})
