import assert from "node:assert/strict"
import { test } from "node:test"
import { Repeat, SVG, Tile, exportSVG } from "@elifba/sumi"
import { element } from "@elifba/sumi/core"

const dot = element("circle", { r: 2 })
const children = (i: number) => element("circle", { r: i })
const led = { def: "led", children: dot }

test("A span counts starts before the edge and preserves cropped Tile placements", () => {
  const pattern = { href: "#arch", y: 3, id: ({ row, col }: { row: number; col: number }) => `row-${row}-${col}` }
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
  assert.deepEqual(Tile.X({ ...led, n: 0, d: 1 }), [])
  assert.deepEqual(Tile.X({ ...led, span: 0.3, size: 0.1 + 0.2, gap: 0 }), Tile.X({ ...led, n: 1, d: 0.1 + 0.2 }))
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

test("Automatic size aligns the leading geometry edge and ignores stroke and sheet scale", () => {
  const shape = element("circle", { r: 2, stroke: "red", "stroke-width": 5 })
  const slots = Tile.X({ def: "dot", x: 1, size: "auto", span: 16, gap: 2, children: shape })
  const expected = Tile.X({ def: "dot", x: 3, n: 3, d: 6, children: shape })
  const sheet = { size: 200, unit: "px", viewBox: "0 0 20 20" } as const
  assert.equal(exportSVG(SVG({ ...sheet, children: slots })), exportSVG(SVG({ ...sheet, children: expected })))
  const empty = Tile.X({ def: "dot", size: "auto", span: 2, gap: 1, children: shape })
  assert.equal(exportSVG(SVG({ ...sheet, children: empty })), exportSVG(SVG(sheet)))
})

test("Automatic Tiles can refer to an inline definition before or after its placement", () => {
  const slots = { span: 10, size: "auto", gap: 2 } as const
  const inline = Tile.X({ ...slots, def: "dot", children: element("circle", { r: 2 }) })
  const uses = Tile.Y({ ...slots, href: "#dot" })
  for (const order of [
    [uses, inline],
    [inline, uses],
  ]) {
    const svg = exportSVG(SVG({ size: 30, children: order }))
    assert.equal(svg.match(/href="#dot"/g)?.length, 4)
    assert.equal(svg.match(/id="dot"/g)?.length, 1)
  }
  const empty = Tile.X({ ...slots, def: "dot", children: element("circle", { r: 6 }) })
  assert.equal(exportSVG(SVG({ size: 30, children: [empty, inline] })), exportSVG(SVG({ size: 30, children: inline })))
})

test("Forward references resolve in each Drawing and preserve transformed geometry and placement classes", () => {
  const tiles = Tile.Y({ href: "#dot", span: 21, size: "auto", gap: 1, id: ({ row }) => "spot-" + row })
  for (const r of [2, 1]) {
    const target = element("g", { id: "dot", transform: "scale(2)", children: element("circle", { r }) })
    const svg = exportSVG(
      SVG({
        size: 50,
        children: [element("g", { transform: "scale(3)", children: tiles }), element("defs", { children: target })],
      }),
    )
    assert.equal(svg.match(/<use /g)?.length, r === 2 ? 2 : 4)
    assert.match(svg, new RegExp(`id="spot-1"[^>]+y="${2 * r}"`))
    assert.match(svg, /tile-row-last/)
  }
})

test("Repeat uses measured widths, calls each candidate once and keeps scoped IDs", () => {
  const calls: number[] = []
  const items = Repeat.X({
    id: "row",
    span: 20,
    size: "auto",
    gap: 1,
    start: 1,
    align: "center",
    children: (i) => {
      calls.push(i)
      return element("circle", { id: "./dot", r: i })
    },
  })
  const svg = exportSVG(SVG({ size: 40, children: items }))
  assert.deepEqual(calls, [1, 2, 3, 4])
  assert.match(svg, /translate\(4 0\)[\s\S]*row-1_dot/)
  assert.match(svg, /translate\(8 0\)[\s\S]*row-2_dot/)
  assert.match(svg, /translate\(14 0\)[\s\S]*row-3_dot/)
  assert.doesNotMatch(svg, /row-4_dot/)
  const fixed = Repeat.Y({ span: 16, size: "auto", n: 3, children: dot })
  assert.match(exportSVG(SVG({ size: 20, children: fixed })), /translate\(0 14\)/)
})

test("Only automatic sizing requires a measurable shape", () => {
  const text = element("text", { children: "Sumi" })
  const manual = Tile.X({ def: "text", size: 10, span: 30, gap: 1, children: text })
  assert.equal(exportSVG(SVG({ size: 40, children: manual })).match(/<use /g)?.length, 2)
  const automatic = Tile.X({ def: "text", size: "auto", span: 30, gap: 1, children: text })
  assert.throws(() => SVG({ size: 40, children: automatic }), /numeric size/)
  const vertical = element("line", { x1: 2, x2: 2, y2: 5 })
  assert.throws(
    () => SVG({ size: 40, children: Repeat.X({ span: 30, gap: 1, size: "auto", children: vertical }) }),
    /positive/,
  )
})

test("Measured children keep enclosing scopes and nested placements", () => {
  const row = Repeat.X({
    id: "./row",
    span: 10,
    gap: 2,
    size: "auto",
    children: element("circle", { id: "./dot", r: 2 }),
  })
  const cells = Repeat.Y({ id: "outer", n: 2, span: 20, size: "auto", children: row })
  const svg = exportSVG(SVG({ size: 30, children: cells }))
  assert.match(svg, /outer-1_row-1_dot/)
  assert.match(svg, /translate\(0 18\)/)
  assert.equal(svg.match(/<circle /g)?.length, 4)
})

test("Measured motifs can reuse a named child inside the same definition", () => {
  const shape = element("g", {
    id: "shape",
    children: [element("circle", { id: "dot", r: 2 }), element("use", { href: "#dot", x: 6 })],
  })
  const rows = Tile.X({ href: "#shape", span: 22, gap: 2, size: "auto" })
  const svg = exportSVG(SVG({ size: 30, children: [rows, element("defs", { children: shape })] }))
  assert.equal(svg.match(/href="#shape"/g)?.length, 2)
  assert.match(svg, /tile-col-last" x="14"/)
})

test("Empty automatic Tile does not shadow a live definition and probes preserve xlink", () => {
  const doc = SVG({
    size: 40,
    "xmlns:xlink": "http://www.w3.org/1999/xlink",
    children: [
      Tile.X({ def: "box", size: "auto", span: 5, gap: 1, children: element("rect", { width: 9, height: 9 }) }),
      element("defs", {
        children: element("g", {
          id: "box",
          children: [
            element("rect", { id: "inner", width: 4, height: 4 }),
            element("use", { "xlink:href": "#inner", x: 6 }),
          ],
        }),
      }),
      Tile.X({ href: "#box", span: 24, gap: 2, size: "auto" }),
    ],
  })
  const svg = exportSVG(doc)
  assert.match(svg, /tile-col-last" x="12"/)
})
