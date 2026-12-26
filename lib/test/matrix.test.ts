import assert from "node:assert/strict"
import { test } from "node:test"
import { Canvas, SVG, choice, color, percent, axis, exportSVG, matrix, isMatrix, param } from "@elifba/sumi"
import { element } from "@elifba/sumi/core"

const box = SVG(
  {
    params: { width: param.mm(2, [1, 10]), height: param.mm(2), side: param.enum("left", ["left", "right"]) },
    profiles: { light: {}, dark: { "#box": { fill: "red" } } },
    canvas: Canvas({ width: 20, height: 20 }),
  },
  ({ width, height }) => element("rect", { id: "box", width, height }),
)

test("Rules match the original row, see previous patches and preserve the original ID", () => {
  const product = matrix({
    drawing: box,
    axes: { width: axis([2, 4], { candidates: [2, 5] }), side: ["left"], profile: ["light", "dark"] },
    derive: ({ width }) => ({ double: width * 2 }),
    exclude: [({ width, profile }) => width === 4 && profile === "dark"],
    rules: (rule) => [
      rule("wider", {
        intent: "Add width.",
        when: { double: 4 },
        apply: ({ width }) => ({
          params: { width: width + 1 },
          rules: { "#box": { stroke: "black", fill: "red" } },
        }),
      }),
      rule("taller", {
        intent: "Use the new width.",
        when: ({ width }) => width === 2,
        apply: ({ double }) => ({
          params: { height: double },
          rules: { "#box": { fill: "blue" } },
        }),
      }),
    ],
  })
  assert(isMatrix(product))
  assert(!isMatrix({ ...product }))
  const result = product.expand()
  const [first, second, third] = result.cells
  assert.ok(first && second && third)
  assert.equal(result.cells.length, 3)
  assert.deepEqual(result.axes.width?.candidates, [5])
  assert.deepEqual(result.axes.side?.candidates, ["right"])
  assert.deepEqual(result.axes.double, { origin: "computed", values: [4, 8] })
  assert.equal(
    first.variantId,
    encodeURIComponent(JSON.stringify([null, ["width", 2], ["side", "left"], ["profile", "light"]])),
  )
  for (const entry of result.rules) assert.deepEqual(entry.targets, [first.variantId, second.variantId])
  const effective = first.resolve()
  assert.deepEqual(effective, {
    params: { width: 3, height: 6, side: "left" },
    profile: "light",
    style: {},
    rules: { "#box": { stroke: "black", fill: "blue" } },
  })
  assert.equal(first.row.width, 2)
  assert.equal(first.resolve({ params: { width: 5 } }).params.width, 5)
  assert.throws(() => second.resolve({ params: { width: 4 } }), /Excluded/)
  assert.equal(third.resolve().params.height, 2)
  assert.equal(first.resolve(undefined, { ...effective, params: { ...effective.params, width: 7 } }).params.width, 7)
  assert.match(exportSVG(first.render(effective)), /fill: blue/)
  assert.deepEqual(
    product.expand().cells.map((c) => c.resolve()),
    result.cells.map((c) => c.resolve()),
  )
})

test("Collections expand the drawing key first and assemblies hydrate shared Params", () => {
  const collection = matrix({
    drawings: { Front: box, Back: box },
    axes: { profile: ["light", "dark"] },
    variantId: ({ drawing: key, profile }) => key.toLowerCase() + "-" + profile,
  }).expand()
  assert.equal(collection.kind, "collection")
  assert.deepEqual(
    collection.cells.map((cell) => cell.variantId),
    ["front-light", "front-dark", "back-light", "back-dark"],
  )
  assert.deepEqual(collection.axes.drawing, { origin: "computed", values: ["Front", "Back"] })
  const parts = matrix({
    kind: "assembly",
    params: { width: param.mm(15) },
    derive: ({ part }) => ({ side: part.toUpperCase() }),
    drawings: {
      left: ({ width }) => box({ width: width / 3 }),
      right: ({ width }) => box({ width: width / 5 }),
    },
  }).expand()
  assert.deepEqual(
    parts.cells.map((cell) => cell.variantId),
    ["left", "right"],
  )
  assert.deepEqual(parts.axes.side?.values, ["LEFT", "RIGHT"])
  const widths = parts.cells.map((cell) => exportSVG(cell.render(cell.resolve())))
  assert.match(widths[0] ?? "", /id="box" width="5"/)
  assert.match(widths[1] ?? "", /id="box" width="3"/)
})

test("Expansion rejects invalid products before render and enforces final exclusions", () => {
  const axes = { width: [2, 3, 4] }
  assert.throws(() => matrix({ drawing: box, axes }).expand(2), /limit/)
  assert.throws(() => matrix({ drawing: box, axes: { width: [] } }).expand(), /Empty/)
  assert.throws(() => matrix({ drawing: box, axes: { width: [0] } }).expand())
  assert.throws(() => matrix({ drawing: box, axes, exclude: () => true }).expand(), /excluded/)
  assert.throws(() => matrix({ drawing: box, axes, derive: () => ({ width: 0 }) }).expand(), /Conflicting/)
  for (const id of ["", "a#b", "a/b", "a b", "same"])
    assert.throws(() => matrix({ drawing: box, axes, variantId: () => id }).expand(), /variantId/)
  const [cell] = matrix({
    drawing: box,
    axes,
    rules: (rule) => [rule("bad", { intent: "Outside the range.", apply: () => ({ params: { width: 11 } }) })],
  }).expand().cells
  assert.ok(cell)
  assert.throws(() => cell.resolve())
})

test("Shared candidates respect every Drawing in either order", () => {
  const paper = "a4"
  const u = SVG({ paper, params: { key: choice("a") } }, () => null)
  const v = SVG({ paper, params: { key: choice("a", "b") } }, () => null)
  for (const drawings of [
    { u, v },
    { v, u },
  ]) {
    const result = matrix({ drawings, axes: { key: ["a"] } }).expand()
    assert.deepEqual(
      result.cells.map((c) => c.variantId),
      Object.keys(drawings).map((k) => encodeURIComponent(JSON.stringify([k, ["key", "a"]]))),
    )
    assert.equal(result.axes.key?.candidates, undefined)
    assert.throws(
      () => matrix({ drawings, axes: { key: axis(["a"], { candidates: ["b"] }) } }).expand(),
      /Invalid value/,
    )
  }
})

test("Discrete lengths, linked inputs and named Style edits survive resolution", () => {
  const measure = param.discrete(param.mm(6), [3.8, 6])
  const sample = SVG(
    {
      paper: "a4",
      params: { measure, sheet: choice("a4", "a5") },
      exclude: (p) => p.measure === 3.8 && p.sheet === "a5",
      style: { ink: color("red"), opacity: percent(75) },
    },
    (_, s) => element("rect", { fill: s.ink, opacity: s.opacity }),
  )
  const expanded = matrix({
    drawing: sample,
    axes: { measure: measure.choices, sheet: ["a4", "a5"] },
    derive: (p) => ({ height: p.measure * 5 }),
  }).expand()
  assert.equal(expanded.cells.length, 3)
  assert.equal(expanded.matching({ measure: 6 }).length, 2)
  assert.equal(expanded.matching({ measure: 3.8, sheet: "a5" }).length, 0)
  const [c] = expanded.matching({ sheet: "a5" })
  assert.ok(c)
  assert.throws(() => sample({ measure: 5 }))
  assert.throws(() => sample({ sheet: "a5", measure: 3.8 }))
  assert.throws(() => c.resolve({ params: { measure: 3.8 } }))
  assert.throws(() => c.resolve({ style: { ink: "invalid" } }))
  assert.throws(() => param.discrete(param.mm(2), [1, 3]))
  assert.throws(() => param.discrete(param.mm(2), [2, 2]))
  const saved = c.resolve({ style: { ink: "navy", opacity: 40 } })
  const change = c.resolve({ params: { sheet: "a4", measure: 3.8 }, style: { ink: "green" } }, saved)
  assert.deepEqual(change.style, { ink: "#008000", opacity: 40 })
  assert.equal(c.effectiveRow(change).height, 19)
  assert.equal(c.row.height, 30)
})

test("Exclusion reasons propagate through direct calls, resolve, and expansion.explain (X16)", () => {
  const drawing = SVG(
    {
      size: 20,
      params: { a: choice("x", "y"), b: choice("m", "n") },
      exclude: (p) => (p.a === "x" && p.b === "n" ? "Incompatible pair." : p.a === "y" && p.b === "m"),
    },
    () => element("rect", { width: 5, height: 5 }),
  )
  assert.throws(() => drawing({ a: "x", b: "n" }), /Incompatible pair\./)
  assert.throws(() => drawing({ a: "y", b: "m" }), /Excluded Drawing inputs\./)
  const expansion = matrix({
    drawing,
    axes: { a: ["x", "y"], b: ["m", "n"] },
  }).expand()
  assert.equal(expansion.cells.length, 2)
  assert.deepEqual(expansion.explain({ a: "x" }), [
    { row: { a: "x", b: "n", profile: null }, reason: "Incompatible pair." },
  ])
  assert.deepEqual(
    expansion.explain().map((entry) => entry.reason),
    ["Incompatible pair.", "Excluded Drawing inputs."],
  )
  assert.throws(() => expansion.cells[0]?.resolve({ params: { b: "n" } }), /Incompatible pair\./)
  const emptyReason = SVG({ size: 20, params: { a: choice("x") }, exclude: () => "   " }, () =>
    element("rect", { width: 5, height: 5 }),
  )
  assert.throws(() => emptyReason(), /empty/)
})
