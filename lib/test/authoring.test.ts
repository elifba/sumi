import assert from "node:assert/strict"
import { test } from "node:test"
import { Scene as measure } from "@elifba/sumi/scene"
import {
  Align,
  Canvas,
  G,
  Hatch,
  Path,
  Repeat,
  SVG,
  Tile,
  Translate,
  anchors,
  exportSVG,
  Scene,
  place,
  solveHandle,
} from "@elifba/sumi"
import { element } from "@elifba/sumi/core"

test("Root dimensions and independent viewBox preserve physical coordinates", () => {
  const canvas = Canvas({ width: 100, height: 100, origin: "center" })
  assert.equal(exportSVG(SVG({ size: 100, origin: "center" })), exportSVG(SVG({ canvas })))
  assert.match(exportSVG(SVG({ paper: "a4", margin: 15, bleed: 3 })), /width="216mm"/)
  const scene = Scene(SVG({ size: [24, 48], unit: "px", viewBox: "0 0 96 96", preserveAspectRatio: "none" }))
  assert.deepEqual(scene.canvas.localToMm, [25.4 / 384, 0, 0, 25.4 / 192, 0, 0])
  assert.throws(() => SVG({ viewBox: [0, 0, 10, 0] }))
})

test("A Drawing registers the same Canvas that its body uses", () => {
  for (const size of [20, () => 20]) {
    let seen: Canvas | undefined
    const sheet = SVG({ size, params: {} }, (_, __, { canvas }) => {
      seen = canvas
      return []
    })
    assert.equal(canvasOf(preRender(sheet()).original), seen)
  }
  assert.throws(() => SVG({ paper: "a4", unit: "px", params: {} }, () => []), /Invalid Paper/)
  // @ts-expect-error Untyped callers can supply a null component.
  assert.throws(() => vector(null, 2), /Invalid compound Param/)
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
  assert.deepEqual(Path({ lines: [] }), [])
  // @ts-expect-error A shared path ID is invalid even for untyped callers.
  assert.throws(() => Path({ lines: [line], id: "shared" }), /shared ID/)
  const box = { x: 0, y: 0, width: 10, height: 10 }
  const d = G.path(line.from).line(line.to)
  // @ts-expect-error Path accepts one geometry input.
  assert.throws(() => Path({ line, d }), /only one path input/)
  // @ts-expect-error Hatch generates independent lines.
  assert.throws(() => Hatch({ box, angle: 0, step: 2, d }), /only one path input/)
  // @ts-expect-error Each hatch span needs its own identity.
  assert.throws(() => Hatch({ box, angle: 0, step: 2, id: "shared" }), /shared ID/)
  assert.deepEqual(Path({ lines: [line, line] }), [Path({ line }), Path({ line })])
  const children = Repeat({
    nx: 2,
    ny: 2,
    children: (x: number, y: number) => element("circle", { cx: x, cy: y, r: 1 }),
  })
  assert.deepEqual(
    children.map((node) => node.kind === "element" && [node.attrs.cx, node.attrs.cy]),
    [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ],
  )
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
  numbers as list,
  font,
  text,
  color,
  bool,
  resolveParams as parameters,
  matrix,
  isDrawing,
  isDocument,
  isParametric,
  hashes,
  preRender,
  canvasOf,
} from "@elifba/sumi"
import { Comment } from "@elifba/sumi/core"

test("Handles accept placed points and keep methods out of the Scene", () => {
  const start = place({ x: 1, y: 1 }, 0, 0)
  const drawing = SVG({ size: 20, params: { x: mm(5) } }, ({ x }, _, { Handle }) =>
    Handle({
      id: "mark",
      at: start.right(x),
      guide: {
        from: start,
        to: start.right(10),
        curve: { kind: "cubic", first: start.down(2), last: start.right(10).down(2) },
      },
      vary: ["x"],
    }),
  )
  const preview = solveHandle({ drawing, revision: "r1" }, "mark", start.right(7), {
    pointer: start.right(5),
    params: { x: 5 },
  })
  assert.equal(preview.params.x, 7)
  const handle = Scene(drawing()).handles[0]
  assert.ok(handle)
  assert.deepEqual(Reflect.ownKeys(handle.point), ["x", "y"])
  assert.deepEqual(handle.guide, {
    from: { x: 1, y: 1 },
    to: { x: 11, y: 1 },
    bezier: { first: { x: 1, y: 3 }, last: { x: 11, y: 3 } },
  })
})

test("A quadratic Handle guide projects its single control into the Scene", () => {
  const drawing = SVG({ size: 20, params: { x: mm(6) } }, ({ x }, _, { Handle }) =>
    Handle({
      id: "tip",
      at: { x, y: 0 },
      guide: { from: { x: 0, y: 0 }, to: { x, y: 0 }, curve: { kind: "quadratic", control: { x: 3, y: 6 } } },
      vary: ["x"],
    }),
  )
  assert.deepEqual(Scene(drawing()).handles[0]?.guide, {
    from: { x: 0, y: 0 },
    to: { x: 6, y: 0 },
    bezier: { first: { x: 2, y: 4 }, last: { x: 4, y: 4 } },
  })
})

test("A host can classify Drawing entries before invoking any author code", () => {
  const entry = SVG({ size: 2, params: {} }, () => assert.fail("The guard executed the body."))
  assert.ok(isDrawing(entry) && isParametric(entry))
  assert.equal(isDocument(entry), false)
  const root = SVG({ size: 2 })
  for (const document of [root, [XMLDecl({}), Comment({ children: "test" }), root]]) {
    assert.ok(isDrawing(document) && isDocument(document))
    assert.equal(isParametric(document), false)
  }
  for (const value of [() => root, matrix({ drawing: entry }), [root, root], null])
    assert.equal(isDrawing(value), false)
})

test("Both Scene entries distinguish source units and placed millimeters", () => {
  const sheet = SVG({
    size: [10, 4],
    unit: "cm",
    children: element("g", {
      transform: "translate(1 0) scale(2)",
      children: element("path", { id: "line", d: "M1 1 H3" }),
    }),
  })
  const tree = preRender(sheet)
  for (const scene of [Scene(sheet), measure(tree), measure(sheet, canvasOf(sheet))]) {
    assert.equal(scene.localBounds("#line").width, 2)
    assert.equal(scene.localSize("#line").width, 2)
    assert.equal(scene.path("#line", { space: "local" }).bounds().width, 2)
    assert.deepEqual(scene.path("#line").bounds(), { x: 30, y: 20, width: 40, height: 0 })
    assert.equal(scene.select("#line")[0]?.geometryBounds?.width, 40)
  }
})

test("A prolog belongs to the serialized document only", () => {
  const declaration = XMLDecl({ standalone: "no" })
  const note = Comment({ children: "sheet" })
  const shape = element("rect", { width: 1, height: 1 })
  const body = () => shape
  const sheet = SVG({ size: 2, params: {}, prolog: [declaration, note] }, body)
  assert.deepEqual(
    Scene(sheet()).nodes.map((node) => node.tag),
    ["svg", "rect"],
  )
  assert.throws(() => SVG({ size: 2, prolog: [note, declaration] }, body), /prolog/)
  assert.throws(() => SVG({ size: 2, prolog: body() }, body), /prolog/)
})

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
  const b = preRender(panel({}, { profile: "print", style: { fill: "#000080" } }))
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
  const sample = SVG(
    { size: 10, params: {}, style: { ink: color("navy") }, profiles: { dark: { ink: "purple" } } },
    (_, s) => {
      const stop = element("stop", { offset: 0, "stop-color": s.ink })
      const paint = element("radialGradient", { id: "glow", children: stop })
      return [element("defs", { children: paint }), element("circle", { r: 4, fill: "url(#glow)" })]
    },
  )
  const light = preRender(sample())
  const dark = preRender(sample({}, { profile: "dark" }))
  const a = await hashes(light, canvasOf(light.original)),
    b = await hashes(dark, canvasOf(dark.original))
  assert.equal(a.geometryHash, b.geometryHash)
  assert.notEqual(a.styleHash, b.styleHash)
  for (const fill of ["url(#missing)", "url(https://example.org/a.svg)"])
    assert.throws(() => exportSVG(SVG({ size: 10, children: element("rect", { fill }) })))
})
