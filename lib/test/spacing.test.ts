import assert from "node:assert/strict"
import { test } from "node:test"
import { Repeat, SVG, Tile, element, exportSVG } from "@roktas/sumi"

const dot = element("circle", { r: 2 })
const children = (i: number) => element("circle", { r: i })
const led = { def: "led", children: dot }

test("A span counts starts before the edge and preserves cropped Tile placements", () => {
  const pattern = { href: "#arch", y: 3, id: (r: number, c: number) => `row-${r}-${c}` }
  assert.deepEqual(
    Tile({ ...pattern, width: 180, ny: 8, d: [29.734, 30] }),
    Tile({ ...pattern, nx: 7, ny: 8, d: [29.734, 30] }),
  )
  assert.equal(Tile({ ...pattern, width: 180, height: 30, d: 15 }).length, 24)
  assert.equal(Tile.X({ ...pattern, span: 180, d: 11.999999999999998 }).length, 16)
  assert.deepEqual(Tile.Y({ ...pattern, span: 0.1, d: 1 }), Tile.Y({ ...pattern, n: 1, d: 1 }))
})

test("Size reserves each slot and alignment distributes the remaining space", () => {
  const slots = { ...led, span: 19, size: 4, gap: 2, x: 1 }
  assert.deepEqual(Tile.X(slots), Tile.X({ ...led, n: 3, d: 6, x: 1 }))
  assert.deepEqual(Tile.X({ ...slots, align: "end" }), Tile.X({ ...led, n: 3, d: 6, x: 4 }))
  assert.deepEqual(Tile.X({ ...slots, align: "center" }), Tile.X({ ...led, n: 3, d: 6, x: 2.5 }))
  assert.deepEqual(Tile.X({ ...slots, align: "between" }), Tile.X({ ...led, n: 3, d: 7.5, x: 1 }))
  assert.deepEqual(Tile.Y({ ...led, span: 19, n: 3, size: 4 }), Tile.Y({ ...led, n: 3, d: 7.5 }))
  assert.deepEqual(Tile.Y({ ...led, span: 10, size: 4, d: 3 }), Tile.Y({ ...led, n: 3, d: 3 }))
  assert.deepEqual(Tile.X({ ...slots, span: 3 }), [])
  assert.deepEqual(Tile.X({ ...slots, span: 0.3, size: 0.1, gap: 0 }), Tile.X({ ...led, n: 3, d: 0.1, x: 1 }))
})

test("Repeat translates each slot and preserves indices and keys", () => {
  const axis = Repeat.Y({ span: 12, size: 4, gap: 2, align: "center", start: 5, keys: ["a", "b"], children })
  const svg = exportSVG(SVG({ size: 20, children: axis }))
  assert.match(svg, /translate\(0 1\)[\s\S]*r="5"[\s\S]*translate\(0 7\)[\s\S]*r="6"/)
  const cells = Repeat({ nx: 2, height: 6, d: [3, 5], children: (col, row) => children(col + row) })
  assert.deepEqual(
    cells.map((e) => e.kind === "element" && e.attrs.transform),
    ["translate(0 0)", "translate(0 5)", "translate(3 0)", "translate(3 5)"],
  )
})

test("Invalid or conflicting dimensions fail before expansion", () => {
  assert.throws(() => Tile.X({ ...led, span: 10, d: 0 }))
  assert.throws(() => Repeat.Y({ span: Infinity, d: 2, children: dot }))
  assert.throws(() => Tile.X({ ...led, span: 10, n: 5, size: 3 }))
  assert.throws(() => Tile.X({ ...led, span: 10, gap: -1, size: 3 }))
  // @ts-expect-error A width replaces the horizontal count.
  assert.throws(() => Tile({ ...led, width: 1, nx: 2, ny: 3, d: 2 }))
  // @ts-expect-error A fixed step and a gap conflict.
  assert.throws(() => Tile.X({ ...led, span: 10, d: 4, size: 3, gap: 1 }))
})
