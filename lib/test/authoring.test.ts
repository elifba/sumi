import assert from "node:assert/strict"
import { test } from "node:test"
import {
  Align,
  Canvas,
  Path,
  Repeat,
  SVG,
  Tile,
  Translate,
  anchors,
  element,
  exportSVG,
  inspectScene,
  place,
} from "moyo"

test("Root dimensions and independent viewBox preserve physical coordinates", () => {
  const canvas = Canvas({ width: 100, height: 100, origin: "center" })
  assert.equal(exportSVG(SVG({ size: 100, origin: "center" })), exportSVG(SVG({ canvas })))
  assert.match(exportSVG(SVG({ paper: "a4", margin: 15, bleed: 3 })), /width="216mm"/)
  const scene = inspectScene(SVG({ size: [24, 48], unit: "px", viewBox: "0 0 96 96", preserveAspectRatio: "none" }))
  assert.deepEqual(scene.canvas.localToMm, [25.4 / 384, 0, 0, 25.4 / 192, 0, 0])
  assert.throws(() => SVG({ viewBox: [0, 0, 10, 0] }))
})

test("Axis tiling preserves direct placements and scoped repeated lines", () => {
  const tiles = Tile.X({
    def: "led",
    n: 3,
    d: 4,
    x: 2,
    children: element("circle", { r: 1 }),
    "fill-opacity": ({ col }) => (col === 1 ? 1 : 0.3),
  })
  const svg = exportSVG(SVG({ size: 20, children: tiles }))
  assert.equal(svg.match(/<use /g)?.length, 3)
  assert.match(svg, /fill-opacity="0.3"[^>]*x="10"/)
  const line = { from: { x: 1, y: 2 }, to: { x: 3, y: 4 } }
  assert.deepEqual(Path({ lines: [line, line] }), [Path({ line }), Path({ line })])
  const children = Repeat({
    nx: 2,
    ny: 2,
    children: (x: number, y: number) => element("circle", { cx: x, cy: y, r: 1 }),
  })
  assert.equal(children.length, 4)
  assert.match(exportSVG(SVG({ size: 20, children: Repeat.Y({ n: 2, d: 4, children }) })), /translate\(0 4\)/)
})

test("Local transforms preserve call order and plain point data", () => {
  const inner = { x: 0, y: 0, width: 44, height: 44 }
  const center = anchors(inner).center
  assert.deepEqual(center.left(4).up(2), { x: 18, y: 20 })
  assert.equal(JSON.stringify(place.Y(center, 4)), '{"x":22,"y":26}')
  assert.equal(String(Align(inner, { ...inner, width: 120, height: 120 })), "translate(38 38)")
  const shift = Translate.X(10)
  const svg = exportSVG(SVG({ size: 30, children: element("circle", { r: 1, transform: shift.Rotate(90) }) }))
  assert.match(svg, /translate\(10 0\) rotate\(90\)/)
  assert.equal(String(shift), "translate(10 0)")
})

import {
  XMLDecl,
  Comment,
  Style,
  mm,
  cm,
  inch,
  px,
  pt,
  rad,
  point,
  percent,
  ratio,
  choice,
  choices,
  paper,
  margin,
  range,
  rect,
  size,
  vector,
  list,
  font,
  text,
  color,
  bool,
  parameters,
  isParametric,
  hashes,
  preRender,
  canvasOf,
} from "moyo"

test("Callable Drawings preserve the prolog, typed units and independent appearance controls", async () => {
  const panel = SVG(
    {
      prolog: [XMLDecl({ standalone: "no" }), Comment({ children: "sheet" })],
      params: {
        edge: cm(3),
        weight: mm(0.6),
        angle: rad(Math.PI),
        origin: point(px(96), pt(72)),
        pad: margin(1, 2),
        aspect: ratio(3, 2),
        fade: percent(50),
      },
      size: (p) => [p.edge, p.edge],
      unit: "cm",
      style: { fill: color("navy"), stroke: color("red"), visible: bool(true) },
      profiles: { print: { fill: "black" } },
    },
    (p, s, { stroke, canvas }) => {
      assert.equal(canvas.inner.width, 3)
      assert.equal(p.weight, 0.06)
      assert.equal(p.angle, 180)
      assert.equal(p.aspect, 1.5)
      assert.equal(p.fade, 0.5)
      assert.deepEqual(p.pad, [1, 2, 1, 2])
      assert.ok(Math.abs(p.origin.x - 2.54) < 1e-10)
      return [
        Style({ rules: { ".panel": s } }),
        element("rect", { class: "panel", width: p.edge, height: 1, "stroke-width": stroke.weight }),
      ]
    },
  )
  assert.ok(isParametric(panel))
  assert.equal(
    isParametric(() => panel()),
    false,
  )
  const a = preRender(panel())
  const b = preRender(panel({}, { profile: "print", style: { fill: "000080" } }))
  assert.equal(exportSVG(panel()), exportSVG(panel({}, { style: { fill: "navy" } })))
  assert.match(exportSVG(panel()), /^<\?xml.*standalone="no".*\n<!--sheet-->/)
  assert.deepEqual(await hashes(a, canvasOf(a.original)), await hashes(b, canvasOf(b.original)))
  assert.throws(() => panel({}, { style: { fill: "redd" } }))
})
test("Compound defaults stay serializable and constraints apply to overrides", () => {
  const fields = {
    sheet: paper("a4", "a5"),
    colors: choices("navy", "lime"),
    side: choice("left", "right"),
    label: text("A", [1, 1]),
    face: font("serif"),
    box: rect(0, 0, 2, 3),
    offset: vector(3, 5),
    span: range(2, 4),
    page: size(2),
    steps: list([1, 2]),
    length: inch(1),
  }
  assert.deepEqual(parameters(fields).page, [2, 2])
  for (const input of [
    { sheet: "a6" },
    { colors: ["navy", "navy"] },
    { side: "top" },
    { label: "ab" },
    { face: "" },
    { box: [1, 2, 0, 3] },
    { offset: [0] },
    { span: [3, 2] },
    { steps: [NaN] },
  ])
    assert.throws(() => parameters(fields, input))
  assert.throws(() => ratio(1, 0))
})

test("Paint servers contribute to appearance and local references are checked", async () => {
  function sample(ink: string) {
    const paint = element("radialGradient", { id: "glow", children: element("stop", { offset: 0, "stop-color": ink }) })
    const doc = SVG({
      size: 10,
      children: [element("defs", { children: paint }), element("circle", { r: 4, fill: "url(#glow)" })],
    })
    return hashes(preRender(doc), canvasOf(doc))
  }
  const a = await sample("navy"),
    b = await sample("purple")
  assert.equal(a.geometryHash, b.geometryHash)
  assert.notEqual(a.styleHash, b.styleHash)
  for (const fill of ["url(#missing)", "url(https://example.org/a.svg)"])
    assert.throws(() => exportSVG(SVG({ size: 10, children: element("rect", { fill }) })))
})
