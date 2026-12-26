import assert from "node:assert/strict"
import { test } from "node:test"
import { Canvas, SVG, Scene, type Child } from "@elifba/sumi"
import { element } from "@elifba/sumi/core"
import { decodeChecks, verify } from "@elifba/sumi/audit"

const schemaVersion = "sumi.checks/1"
const targets = { kind: "group", selector: ".row" }
const spacing = {
  id: "spacing",
  title: "Keep equal gaps",
  relation: "equalSpacing",
  axis: "x",
  targets,
  tolerance: 0.01,
}
const pitch = {
  id: "pitch",
  title: "Maintain pitch",
  relation: "perpendicularPitch",
  targets,
  basis: "ink",
  nominal: 9,
  tolerance: 0,
}
const clearance = {
  id: "clear",
  title: "Leave room",
  relation: "minInkClearance",
  targets,
  basis: "ink",
  box: "trim",
  min: 1,
}

function run(children: Child, ...entries: unknown[]) {
  const scene = Scene(SVG({ canvas: Canvas({ width: 50, height: 30 }), children }))
  const checks = decodeChecks({ schemaVersion, checks: entries })
  return verify({ params: {}, scene, style: {}, rules: {} }, { checks }).findings
}
const row = (x: number) =>
  element("line", {
    id: "bar" + Math.round(x),
    class: "row",
    x1: x,
    x2: x,
    y1: 1,
    y2: 10,
    stroke: "black",
    "stroke-width": 1,
  })

test("Saved Checks reject malformed files, inconsistent relations and insufficient target sets", () => {
  assert.deepEqual(decodeChecks({ schemaVersion, checks: [] }), [])
  for (const file of [
    { schemaVersion: "sumi.checks/2", checks: [] },
    { schemaVersion, checks: [spacing, spacing] },
    { schemaVersion, checks: [], extra: 1 },
  ])
    assert.throws(() => decodeChecks(file))
  for (const entry of [
    { ...spacing, axis: "z" },
    { ...spacing, basis: "ink" },
    { ...spacing, tolerance: NaN },
    { ...spacing, targets: { ...targets, minCount: 2 } },
    { ...spacing, targets: { ...targets, selector: "distance(#a,#b)" } },
    { ...spacing, targets: { kind: "fixed", keys: ["#a", "#b"] } },
    { ...spacing, targets: { kind: "fixed", keys: ["#a", "#b", "#a"] } },
    { ...pitch, nominal: 0 },
    { ...pitch, tolerance: -1 },
    { ...pitch, box: "trim" },
    { ...clearance, basis: "centerline" },
    { ...clearance, min: Infinity },
    { ...clearance, title: " " },
  ])
    assert.throws(() => decodeChecks({ schemaVersion, checks: [entry] }))
})

test("Spacing uses the full gap range and fails when the group shrinks or a fixed target disappears", () => {
  const keys = ["#bar2", "#bar12", "#bar22"]
  const fixed = { ...spacing, id: "fixed", targets: { kind: "fixed", keys } }
  const [group, exact] = run([2, 12, 22.015].map(row), spacing, fixed)
  assert.equal(group?.status, "fail")
  assert.deepEqual(group?.targets, keys)
  const range = group?.measured.value
  assert.ok(typeof range === "number" && Math.abs(range - 0.015) < 1e-12)
  assert.deepEqual(exact?.measured, group?.measured)
  assert.deepEqual(
    run([2, 12].map(row), spacing, fixed).map((item) => item.status),
    ["fail", "fail"],
  )
  assert.deepEqual(
    run([2, 12, 32].map(row), { ...spacing, tolerance: 10 }, fixed).map((item) => item.status),
    ["pass", "fail"],
  )
})

test("Pitch measures successive ink gaps and clearance keeps its sign", () => {
  const [gaps, edge] = run([0, 10, 20].map(row), pitch, clearance)
  assert.equal(gaps?.status, "pass")
  assert.deepEqual(gaps?.measured, { value: [9, 9], unit: "mm" })
  assert.equal(edge?.status, "fail")
  assert.deepEqual(edge?.measured, { value: -0.5, unit: "mm" })
  assert.equal(run([row(2), element("line", { class: "row", x1: 0, y1: 0, x2: 5, y2: 0 })], pitch)[0]?.status, "fail")
  const diagonal = element("line", {
    class: "row",
    x2: 4,
    y2: 3,
    stroke: "black",
    "stroke-dasharray": [1, 2],
    transform: "scale(1 2)",
  })
  assert.equal(run([row(2), diagonal], pitch)[0]?.status, "fail")
  assert.equal(run(element("text", { class: "row", children: "A" }), clearance)[0]?.status, "needs-dom")
})

test("Hidden strokes keep their centerlines but cannot satisfy an ink pitch Check", () => {
  const hidden = element("g", { display: "none", children: row(12) })
  const children = [row(2), hidden]
  const [ink, centerline] = run(children, pitch, { ...pitch, id: "center", basis: "centerline", nominal: 10 })
  assert.equal(ink?.status, "fail")
  assert.equal(centerline?.status, "pass")
  const group = Scene(SVG({ size: 50, children: element("g", { id: "group", children: [...children, row(22)] }) }))
  assert.deepEqual(group.pitch("#group", "ink"), [19])
})

test("Saved membership compares each run with the approved keys and measures new group members", () => {
  const keys = ["#bar2", "#bar12", "#bar22"]
  const group = { ...spacing, targets: { ...targets, keys } }
  const checks = decodeChecks({ schemaVersion, checks: [group] })
  keys.pop()
  const inspect = (xs: number[]) => {
    const scene = Scene(SVG({ canvas: Canvas({ width: 50, height: 30 }), children: xs.map(row) }))
    return verify({ params: {}, scene, style: {}, rules: {} }, { checks }).findings[0]
  }
  const moved = inspect([42, 22, 32])
  assert.deepEqual(moved?.membership, { added: ["#bar42", "#bar32"], removed: ["#bar2", "#bar12"] })
  assert.equal(moved?.status, "pass")
  assert.equal(inspect([2, 12, 22, 33])?.status, "fail")
  assert.deepEqual(inspect([22, 12, 2])?.membership, { added: [], removed: [] })
  assert.deepEqual(inspect([2])?.membership, { added: [], removed: ["#bar12", "#bar22"] })
  assert.throws(() => decodeChecks({ schemaVersion, checks: [group] }))
  assert.throws(() =>
    decodeChecks({ schemaVersion, checks: [{ ...spacing, targets: { ...targets, keys: ["#a", "#a", "#b"] } }] }),
  )
})
