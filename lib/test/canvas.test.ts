import assert from "node:assert/strict"
import { test } from "node:test"
import { Canvas, Margin, Paper } from "@elifba/sumi/canvas"
import { SVG, exportSVG, fitCanvas, Scene } from "@elifba/sumi"
import { element } from "@elifba/sumi/core"
import { apply, compose, inverse, rotate, type Point } from "@elifba/sumi/geometry"
import { parse } from "@elifba/sumi/derender"

test("Paper presets and local sizes are immutable and keep their units", () => {
  assert.ok(Object.isFrozen(Paper) && Object.isFrozen(Paper.a4))
  const card = Paper.business.portrait()
  assert.equal(card.width, 55)
  assert.equal(card.height, 85)
  assert.equal(card.portrait(), card)
  assert.equal(Paper.icon64.landscape(), Paper.icon64)
  assert.equal(Paper.icon64.with({ width: 128 }).unit, "px")
  assert.equal(Paper.icon64.width, 64)
  const local = Paper({ width: 210, height: 297 })
  assert.equal(local.name, "custom")
  assert.equal(local.unit, "mm")
  assert.deepEqual(Canvas(local).trim, Canvas(Paper.a4).trim)
  for (const width of [0, -1, Infinity, NaN]) assert.throws(() => Paper({ width, height: 1 }), RangeError)
})

test("Facing margins resolve once and rotate with bleed, including on squares", () => {
  const edges = { top: 1, bottom: 3, inside: 4, outside: 2 }
  assert.deepEqual(Margin({ ...edges, side: "verso" }), [1, 4, 3, 2])
  assert.deepEqual(Margin([1, 2, 3]), [1, 2, 3, 2])
  const sheet = Canvas({ ...Paper.icon64, margin: { ...edges, side: "recto" }, bleed: [5, 6, 7, 8] })
  edges.top = 10
  assert.deepEqual(sheet.margin, [1, 2, 3, 4])
  assert.ok(Object.isFrozen(sheet.margin))
  assert.equal(sheet.landscape(), sheet)
  assert.equal(sheet.portrait(), sheet)
  const turned = sheet.rotate()
  assert.deepEqual(turned.margin, [4, 1, 2, 3])
  assert.deepEqual(turned.inner, { x: 0, y: 0, width: 60, height: 58 })
  assert.deepEqual(turned.bleed, { x: -10, y: -12, width: 76, height: 78 })
  assert.throws(() => Margin([0, -1]))
  assert.throws(() => Margin([]))
  assert.throws(() => Margin([1, 2, 3, 4, 5]))
})

test("Explicit origins rotate about zero and named origins follow the new trim", () => {
  const sheet = Canvas({ width: 100, height: 60, origin: [7, -9], margin: [5, 8, 7, 10], bleed: [1, 2, 3, 4] })
  const portrait = sheet.portrait()
  assert.deepEqual(portrait.origin, [-51, 7])
  const restored = portrait.rotate().rotate().rotate()
  assert.deepEqual(restored.trim, sheet.trim)
  assert.deepEqual(restored.inner, sheet.inner)
  assert.deepEqual(restored.bleed, sheet.bleed)
  assert.deepEqual(sheet.with({ origin: "center" }).rotate().trim, { x: -30, y: -50, width: 60, height: 100 })
  const inner = sheet.with({ origin: "inner" })
  assert.deepEqual(inner.inner, { x: 0, y: 0, width: 82, height: 48 })
  assert.match(exportSVG(SVG({ canvas: inner })), /viewBox="-14 -6 106 64"/)
  assert.throws(() => sheet.with({ height: 12 }))
})

test("A fitted sheet translates the content into its padded inner box", () => {
  const bounds = { x: -7, y: 9, width: 20, height: 30 }
  const { canvas, translation } = Canvas.fit(bounds, { padding: [1, 2, 3, 4], unit: "cm", origin: "paper" })
  assert.deepEqual(canvas.trim, { x: 0, y: 0, width: 26, height: 34 })
  assert.deepEqual(translation, { x: 11, y: -8 })
  assert.equal(canvas.unit, "cm")
  assert.deepEqual(Canvas.fit(bounds, { padding: 5 }).translation, { x: 7, y: -9 })
  assert.throws(() => Canvas.fit({ ...bounds, width: 0 }, { padding: 1 }))
  assert.throws(() => Canvas.fit({ ...bounds, y: NaN }))
})

function close(actual: Point, expected: Point): void {
  assert.ok(Math.hypot(actual.x - expected.x, actual.y - expected.y) < 1e-10, JSON.stringify(actual))
}

test("A Scene maps local coordinates through trim millimeters to PDF points in all five units", () => {
  const units = { mm: 25.4, cm: 2.54, in: 1, pt: 72, px: 96 }
  for (const unit of ["mm", "cm", "in", "pt", "px"] as const) {
    const scale = units[unit] / 25.4
    const sheet = Canvas({
      width: 100 * scale,
      height: 60 * scale,
      margin: [5, 8, 7, 10].map((n) => n * scale),
      bleed: [1, 2, 3, 4].map((n) => n * scale),
      unit,
    })
    const { localToMm, mmToLocal, mmToPDF, pdfToMm } = Scene(SVG({ canvas: sheet })).canvas
    const zero = apply(localToMm, { x: 0, y: 0 })
    close(zero, { x: 10, y: 5 })
    close(apply(mmToPDF, zero), { x: (14 * 72) / 25.4, y: (58 * 72) / 25.4 })
    const point = { x: 8.25 * scale, y: -3.125 * scale }
    const pdf = apply(compose(mmToPDF, localToMm), point)
    close(apply(compose(mmToLocal, pdfToMm), pdf), point)
  }
})

test("Imported viewport mappings include letterboxing and invert consistently", () => {
  const { canvas } = Scene(parse('<svg width="200mm" height="100mm" viewBox="5 -3 50 50"/>'))
  close(apply(canvas.localToMm, { x: 5, y: -3 }), { x: 50, y: 0 })
  close(apply(canvas.mmToLocal, { x: 150, y: 100 }), { x: 55, y: 47 })
  const matrix = rotate(37, 5, -2)
  const point = { x: 3, y: 11 }
  close(apply(inverse(matrix), apply(matrix, point)), point)
  assert.throws(() => inverse([1, 2, 2, 4, 0, 0]), RangeError)
})

test("Fitting a Drawing converts its measured bounds and maps the original content into the new sheet", () => {
  const document = SVG({
    canvas: Canvas({ width: 10, height: 6, unit: "cm", origin: "center" }),
    children: element("rect", { x: -3, y: -1, width: 4, height: 2, stroke: "blue", "stroke-width": 0.4 }),
  })
  const fit = fitCanvas(document, { padding: [1, 2, 3, 4], origin: "paper" })
  assert.equal(fit.status, "ok")
  assert.deepEqual(fit.canvas.trim, { x: 0, y: 0, width: 46, height: 24 })
  close(apply(fit.transform, { x: -3, y: -1 }), { x: 4, y: 1 })
  const ink = fitCanvas(document, { basis: "ink", unit: "cm" })
  assert.equal(ink.status, "ok")
  assert.equal(ink.canvas.trim.width, 4.4)
  close(apply(ink.transform, { x: -3, y: -1 }), { x: 0.2, y: 0.2 })
})

test("A host resolves percentages while missing font metrics and empty content stay distinct", () => {
  const source = parse('<svg width="50%" height="25%" viewBox="0 0 10 5"><rect width="10" height="5"/></svg>')
  assert.equal(fitCanvas(source).status, "needs-dom")
  const fit = fitCanvas(source, { viewport: { width: 200, height: 200, unit: "mm" } })
  assert.equal(fit.status, "ok")
  assert.deepEqual(fit.canvas.inner, { x: 0, y: 0, width: 100, height: 50 })
  const canvas = Canvas(Paper.a6)
  assert.equal(fitCanvas(SVG({ canvas, children: element("text", { children: "Ink" }) })).status, "needs-dom")
  assert.throws(() => fitCanvas(SVG({ canvas })), /empty/)
  assert.throws(() => fitCanvas(SVG({ canvas, children: element("line", { x2: 10 }) })), RangeError)
})

test("Architectural scale preserves sheet dimensions and physical measurements", () => {
  const canvas = Canvas({ width: 120, height: 60, margin: 10, bleed: [1, 2, 3, 4], scale: 50 })
  assert.equal(canvas.toUnit(1, "cm"), 500)
  assert.deepEqual(canvas.inner, { x: 0, y: 0, width: 5000, height: 2000 })
  assert.deepEqual(canvas.with({ origin: [2, 3] }).rotate().origin, [-3003, 2])
  assert.equal(canvas.rotate().scale, 50)
  const root = SVG({ canvas, children: element("rect", { id: "room", width: 5000, height: 1000 }) })
  assert.match(exportSVG(root), /width="126mm" height="64mm" viewBox="-700 -550 6300 3200"/)
  const scene = Scene(root)
  assert.deepEqual(scene.select("#room")[0]?.geometryBounds, { x: 10, y: 10, width: 100, height: 20 })
  assert.deepEqual(scene.clearance("#room"), [10])
  close(apply(scene.canvas.mmToPDF, { x: 0, y: 0 }), { x: (4 * 72) / 25.4, y: (63 * 72) / 25.4 })
  assert.equal(scene.snapshot({}).canvas.scale, 50)
  for (const scale of [0, -1, NaN, Infinity]) assert.throws(() => canvas.with({ scale }), RangeError)
})
