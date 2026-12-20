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
