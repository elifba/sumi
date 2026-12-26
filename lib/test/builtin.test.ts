import assert from "node:assert/strict"
import { test } from "node:test"
import { Canvas, SVG, element, Scene, type Child } from "@elifba/sumi"
import {
  builtin,
  composePolicies,
  duplicateSegments,
  hierarchy,
  maxStroke,
  maxTravel,
  minContrast,
  minMargin,
  minStroke,
  noOverlap,
  noOcclusion,
  policy,
  verify,
  withinCanvas,
} from "@elifba/sumi/audit"

function input(children: Child) {
  return {
    params: {},
    style: {},
    rules: {},
    scene: Scene(SVG({ canvas: Canvas({ width: 50, height: 30, bleed: 1, origin: "paper" }), children })),
  }
}
const line = (id: string, y: number, width: number) =>
  element("line", { id, x1: 5, x2: 15, y1: y, y2: y, stroke: "black", "stroke-width": width })

test("Built-in Policies share containment and distinguish fill from repeated cuts", () => {
  const combined = composePolicies(
    builtin.print,
    builtin.plotter,
    builtin.laser,
    policy([withinCanvas(), duplicateSegments()]),
  )
  const drawing = input([element("circle", { id: "dot", cx: 1, cy: 5, r: 2 }), line("one", 10, 1), line("two", 10, 1)])
  const { findings } = verify(drawing, { policy: combined })
  assert.deepEqual(
    findings.map(({ checkId, status }) => [checkId, status]),
    [
      ["withinCanvas", "pass"],
      ["noFill", "fail"],
      ["duplicateSegments", "fail"],
    ],
  )
  assert.deepEqual(findings[1]?.targets, ["#dot"])
  assert.equal(findings[2]?.measured.value, 1)
  assert.throws(() => composePolicies(builtin.laser, policy([duplicateSegments(1)])), /Conflicting/)
  const strict = builtin.print.extend({ override: [withinCanvas("trim")] })
  assert.equal(verify(drawing, { policy: strict }).findings[0]?.status, "fail")
  const text = input(element("text", { children: "text" }))
  assert.equal(verify(text, { policy: builtin.print }).findings[0]?.status, "needs-dom")
})

test("Plotter review distinguishes visible, excluded and unresolved clipped fills", () => {
  const clip = element("defs", {
    children: element("clipPath", { id: "crop", children: element("rect", { width: 10, height: 10 }) }),
  })
  for (const [shape, expected] of [
    [element("rect", { x: 8, width: 5, height: 5 }), "fail"],
    [element("rect", { x: 10, width: 5, height: 5 }), "pass"],
    [element("text", { children: "Label" }), "needs-dom"],
  ] as const) {
    const drawing = input([clip, element("g", { "clip-path": "url(#crop)", children: shape })])
    const result = verify(drawing, { policy: builtin.plotter })
    assert.equal(result.findings.find((finding) => finding.checkId === "noFill")?.status, expected)
  }
})

test("Explicit limits use millimeters, pen-up distance, swatch contrast and stroke hierarchy", () => {
  const drawing = input([line("heavy", 5, 2), line("light", 10, 0.5)])
  const limits = policy([
    minStroke(0.5),
    maxStroke(1.9),
    minMargin(4),
    maxTravel(11),
    minContrast(21, "white"),
    hierarchy("#heavy", "#light", 4),
    noOverlap("#heavy", "#light"),
  ])
  const { findings } = verify(drawing, { policy: limits })
  assert.deepEqual(
    findings.map((item) => item.status),
    ["pass", "fail", "pass", "fail", "pass", "pass", "pass"],
  )
  assert.deepEqual(
    findings.map((item) => item.measured.value),
    [0.5, 2, 4, Math.sqrt(125), 21, 4, 0],
  )
  assert.throws(() => minStroke(NaN))
  assert.throws(() => duplicateSegments(-1))
  assert.throws(() => maxTravel(-1))
})

test("Hierarchy measures nested strokes and overlap requires both selections", () => {
  const drawing = input([element("g", { id: "group", children: line("heavy", 5, 2) }), line("light", 10, 0.5)])
  const { findings } = verify(drawing, { checks: [hierarchy("#group", "#light", 4), noOverlap("#group", "#absent")] })
  assert.deepEqual(
    findings.map((item) => item.status),
    ["pass", "fail"],
  )
})

test("Occlusion requires full coverage by opaque ink later in paint order", () => {
  const spot = element("circle", { id: "spot", cx: 10, cy: 10, r: 2 })
  const cover = element("rect", { id: "cover", x: 7, y: 7, width: 6, height: 6, fill: "#fff" })
  const drawing = input([spot, cover])
  const check = noOcclusion("#spot", "#cover")
  assert.equal(verify(drawing, { checks: [check] }).findings[0]?.status, "fail")
  assert.deepEqual(drawing.scene.occluded("#*"), [{ a: "#spot", b: "#cover", occluded: true }])
  assert.equal(drawing.scene.occluded("#cover", "#spot")[0]?.occluded, false)
  for (const other of [
    element("g", { opacity: 0.5, children: cover }),
    element("circle", { id: "cover", cx: 10, cy: 10, r: 4, stroke: "black", fill: "none" }),
    element("rect", { id: "cover", width: 20, height: 20, fill: "#0008" }),
    element("rect", { id: "cover", width: 10, height: 20 }),
    element("polygon", { id: "cover", points: [0, 0, 20, 0, 0, 20] }),
  ])
    assert.equal(verify(input([spot, other]), { checks: [check] }).findings[0]?.status, "pass")
  const group = element("g", { opacity: 0.5, children: [spot, cover] })
  assert.equal(input(group).scene.occluded("#spot", "#cover")[0]?.occluded, true)
  const text = element("text", { id: "spot", children: "A" })
  assert.equal(verify(input([text, cover]), { checks: [check] }).findings[0]?.status, "needs-dom")
})

const box = (id: string, fill: string) => element("rect", { id, width: 5, height: 5, fill })

test("Transparent marks have no ink to hide and partial alpha cannot conceal a mark", () => {
  for (const fill of ["transparent", "#1230", "#11223300", "rgba(0,0,0,0)", "rgb(0 0 0 / 0%)"]) {
    const { scene } = input([box("a", fill), box("b", "black")])
    assert.equal(scene.select("#a")[0]?.inkBounds, null)
    assert.equal(scene.occluded("#a", "#b")[0]?.occluded, false)
  }
  for (const [fill, covered] of [
    ["rgba(0,0,0,0.3)", false],
    ["rgb(0 0 0 / 100%)", true],
  ] as const) {
    const { scene } = input([box("a", "white"), box("b", fill)])
    assert.equal(scene.occluded("#a", "#b")[0]?.occluded, covered)
  }
})
