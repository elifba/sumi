import assert from "node:assert/strict"
import { test } from "node:test"
import { Canvas, SVG, Scene, renderSVG } from "@elifba/sumi"
import { element } from "@elifba/sumi/core"
import {
  curveBounds,
  curveLength,
  curvePoint,
  type Arc,
  type Bezier,
  type Cubic,
  type Quadratic,
} from "@elifba/sumi/geometry"

function path(d: string) {
  const tree = renderSVG(
    SVG({ canvas: Canvas({ width: 60, height: 60 }), children: element("path", { id: "shape", d }) }),
  )
  const [shape] = Scene(tree).select("#shape")
  assert.ok(shape)
  return { svg: tree.svg, box: shape.geometryBounds, fillable: shape.fillable }
}

test("Cubic and quadratic smooth paths use reflected controls and full precision for extrema", () => {
  assert.deepEqual(path("M0,0 C0,8 8,8 8,0 s8,-8 8,0").box, { x: 0, y: -6, width: 16, height: 12 })
  const quadratic = path("M0 0 q5 8 10 0 T20 0 z")
  assert.deepEqual(quadratic.box, { x: 0, y: -4, width: 20, height: 8 })
  assert.equal(quadratic.fillable, true)
  assert.match(path("M0 0 C1.11115 2 3 4 5 6").svg, /M 0 0 C 1.1112 2 3 4 5 6/)
  assert.equal(path("M0 0Q5 8.00001 10 0").box?.height, 4.000005)
})

test("Both Bézier degrees share the curve measurements and keep their original commands", () => {
  const from = { x: 0, y: 0 },
    to = { x: 6, y: 0 }
  const quadratic: Quadratic = { kind: "quadratic", control: { x: 3, y: 6 } }
  const cubic: Cubic = { kind: "cubic", first: { x: 2, y: 4 }, last: { x: 4, y: 4 } }
  const curves: readonly Bezier[] = [quadratic, cubic]
  const wide: Quadratic = { kind: "quadratic", control: { x: 1e308, y: 0 } }
  assert.ok(Math.abs(curvePoint(from, to, wide, 0.5).x / 1e308 - 0.5) < 1e-15)
  for (const curve of curves) {
    assert.deepEqual(curvePoint(from, to, curve, 0.5), { x: 3, y: 3 })
    assert.deepEqual(curveBounds(from, to, curve), { x: 0, y: 0, width: 6, height: 3 })
    const length = curveLength(from, to, curve)
    assert.ok(length !== null && Math.abs(length - 8.873657145) < 0.001)
  }
  const scene = Scene(
    SVG({ size: 10, children: element("path", { id: "pair", d: "M0 0 Q3 6 6 0 M0 0 C2 4 4 4 6 0" }) }),
  )
  const segments = scene.snapshot().nodes.find((n) => n.stableKey === "#pair")?.segments
  assert.deepEqual(
    segments?.map((s) => s.command),
    ["Q", "C"],
  )
  for (const [subpath, curve] of curves.entries()) {
    assert.deepEqual(scene.path("#pair", { subpath }).edge(0).curve, curve)
    assert.deepEqual(segments?.[subpath]?.bezier, { first: cubic.first, last: cubic.last })
  }
})

test("A nearly quadratic cubic keeps its interior extremum in both directions", () => {
  for (const sign of [1, -1]) {
    const box = path(`M0 0 C1 ${sign} 2 ${sign} 3 ${sign}e-16`).box
    assert.ok(box)
    assert.ok(Math.abs(box.height - 0.75) < 1e-14)
    assert.equal(box.y, sign < 0 ? -box.height : 0)
  }
})

test("Cubic point and length use the original controls and respect the requested error", () => {
  const from = { x: 0, y: 0 },
    to = { x: 1, y: 0 }
  const curve: Cubic = { kind: "cubic", first: { x: 0, y: 1 }, last: { x: 1, y: 1 } }
  assert.deepEqual(curvePoint(from, to, curve, 0.5), { x: 0.5, y: 0.75 })
  // The speed is 3(2t² - 2t + 1), so the unscaled length is exactly two.
  const length = curveLength(from, to, curve, 1e-6, [0, -3, 3, 0, 27, -2])
  assert.ok(length !== null && Math.abs(length - 6) <= 1e-6)
  assert.equal(curveLength(from, to, curve, 1e-16), null)
  assert.throws(() => curvePoint(from, to, curve, 1.1), RangeError)
  assert.throws(() => curveLength(from, to, curve, 0), RangeError)
  assert.throws(() => curveBounds(from, { x: Infinity, y: 0 }, curve), RangeError)
})

test("Directed arc length follows the corrected radii and transformed ellipse", () => {
  const from = { x: 2, y: 0 },
    to = { x: 0, y: 1 }
  const arc: Arc = { kind: "arc", rx: 2, ry: 1, angle: 0, large: false, sweep: true }
  const mid = curvePoint(from, to, arc, 0.5)
  assert.ok(Math.hypot(mid.x - Math.SQRT2, mid.y - Math.SQRT1_2) < 1e-12)
  for (const large of [false, true]) {
    const length = curveLength(from, to, { ...arc, large }, 1e-6, [1, 0, 0, 2, 0, 0])
    assert.ok(length !== null && Math.abs(length - (large ? 3 : 1) * Math.PI) <= 1e-6)
  }
  const end = { x: -2, y: 0 }
  const half = curveLength(from, end, { ...arc, rx: 1 }, 1e-6)
  assert.ok(half !== null && Math.abs(half - 2 * Math.PI) <= 1e-6)
  const flat = { ...arc, rx: 1e18, ry: 1e18 }
  assert.equal(curveLength(from, end, flat), 4)
  assert.ok(Math.abs(curvePoint(from, end, flat, 0.5).x) < 1e-12)
})

test("Arcs retain case, separate adjacent flags, and bound only the directed sweep", () => {
  const arc = path("M0 0a10 5 0 0120 0")
  assert.match(arc.svg, /M 0 0 a 10 5 0 0 1 20 0/)
  assert.deepEqual(arc.box, { x: 0, y: -5, width: 20, height: 5 })
  assert.equal(path("M0 0A10 5 0 0 0 20 0").box?.height, 5)
  for (const d of ["M0 0 A1 1 0 2 0 1 1", "M0 0 A-1 1 0 0 0 1 1", "M0 0 C1 2 3", "M0 0z1", "M0 0 q1 2,,3 4"])
    assert.throws(() => path(d))
})
