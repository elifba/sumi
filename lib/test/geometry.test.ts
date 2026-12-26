import assert from "node:assert/strict"
import { test } from "node:test"
import {
  Canvas,
  Grid,
  G,
  Hatch,
  Repeat,
  Ruler,
  SVG,
  Style,
  Tile,
  exportSVG,
  geometric,
  hashes,
  inset,
  Scene,
  param,
  preRender,
} from "@elifba/sumi"
import { element } from "@elifba/sumi/core"
import { jsx } from "@elifba/sumi/jsx-runtime"
import {
  anchors,
  edges,
  equation,
  hatch,
  intersect,
  line,
  parallelogram,
  pitch,
  polar,
  sweep,
  vec,
  type Polygon,
  type Polyline,
} from "@elifba/sumi/geometry"

const canvas = Canvas({ width: 90, height: 60 })
function close(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} differs from ${expected}`)
}

test("Directed lines preserve clockwise angles while carriers extend beyond both endpoints", () => {
  const origin = { x: 4, y: 3 }
  const down = line(origin, { length: 2, angle: 90 })
  assert.deepEqual(polar(down), { length: 2, angle: 90 })
  assert.deepEqual(vec(polar({ from: down.to, to: origin })), { x: 0, y: -2 })
  const across = line({ x: 10, y: 15 }, { length: 4, angle: 0 })
  const vertical = equation(down)
  assert.deepEqual(intersect(vertical, equation(across)), { x: 4, y: 15 })
  assert.equal(intersect(vertical, equation({ from: down.to, to: origin })), null)
  assert.equal(intersect(vertical, equation(line(across.to, { angle: 270, length: 8 }))), null)
  assert.throws(() => equation({ from: origin, to: origin }), /direction/)
  assert.throws(() => polar({ from: origin, to: { x: Infinity, y: 2 } }), RangeError)
  assert.throws(() => line(origin, { length: -1, angle: 0 }), RangeError)
})

function carrier(origin: G.Point, angle: number) {
  return equation(line(origin, { angle, length: 10 }))
}

test("Parallel carriers stay parallel through normalization and opposite turns", () => {
  const a = { x: 0, y: 0 },
    b = { x: 0, y: 5 }
  for (const angle of [0.1, 12.3, 45.7, ...Array.from({ length: 360 }, (_, i) => i)]) {
    assert.equal(intersect(carrier(a, angle), carrier(b, angle + 180)), null)
    assert.throws(() => parallelogram(a, { angle, length: 10 }, { angle: angle + 180, length: 5 }), RangeError)
  }
  assert.equal(
    intersect(equation({ from: a, to: { x: 1, y: 3 } }), equation({ from: { x: 10, y: 0 }, to: { x: 15, y: 15 } })),
    null,
  )
  assert.ok(intersect(carrier(a, 0), carrier(b, 1e-10)))
})

test("Affine scaling holds a pivot, supports reflection and rejects nonfinite geometry", () => {
  const p = { x: 4, y: 3 },
    mirror = G.scale(-1, 2, 4, 3)
  assert.deepEqual(G.apply(mirror, p), p)
  assert.deepEqual(G.apply(mirror, { x: 6, y: 4 }), { x: 2, y: 5 })
  assert.deepEqual(G.apply(G.scale(2), p), { x: 8, y: 6 })
  for (const n of [NaN, Infinity, -Infinity]) {
    assert.throws(() => G.scale(1, n), RangeError)
    assert.throws(() => G.translate(n, 0), RangeError)
    assert.throws(() => G.rotate(0, n, 0), RangeError)
    assert.throws(() => G.apply(G.identity, { x: n, y: 0 }), RangeError)
    assert.throws(() => G.dot({ x: n, y: 0 }, p), RangeError)
    assert.throws(() => G.cross({ x: 0, y: n }, p), RangeError)
  }
  assert.throws(() => G.scale(3, 1, 1e308), RangeError)
  assert.throws(() => G.apply(G.scale(1e308), p), RangeError)
})

test("A slanted parallelogram uses the closing side and a polyline stays open", () => {
  const { topLeft, topRight, bottomRight, bottomLeft, center } = anchors({ x: 1, y: 1, width: 6, height: 3 })
  assert.deepEqual(center, { x: 4, y: 2.5 })
  const side = polar({ from: { x: 3, y: 4 }, to: topLeft })
  const base = { length: 4, angle: 0 }
  const shape = parallelogram(topLeft, base, side)
  const [a, b, c, d] = shape.points
  assert.deepEqual(b, { x: topRight.x - 2, y: topRight.y })
  close(c.x, bottomRight.x)
  close(c.y, bottomRight.y)
  close(d.x, bottomLeft.x + 2)
  assert.deepEqual(edges(shape).at(-1), { from: d, to: a })
  const open: Polyline = { points: shape.points, closed: false }
  assert.deepEqual(edges(open), edges(shape).slice(0, 3))
  const rows = hatch(shape, 0, 1)
  assert.equal(rows.length, 2)
  for (const row of rows) close(polar(row).length, 4)
  assert.throws(() => parallelogram(a, base, { length: 2, angle: 180 }), RangeError)
  assert.throws(() => edges({ closed: false, points: [a] }), RangeError)
})

test("A grid fits whole major intervals and retains coincident minor ticks", () => {
  const scale = Ruler(93, 1, 10)
  assert.equal(scale.margin, 1.5)
  assert.equal(scale.length, 90)
  assert.equal(scale.minor.length, 91)
  assert.equal(scale.major.at(-1), 91.5)
  const grid = Grid(canvas.inner, 6, 5)
  assert.equal(grid.rows, 2)
  assert.equal(grid.row.height, 30)
  assert.deepEqual(grid.minor.horizontal[5], grid.major.horizontal[1])
  assert.deepEqual(
    grid.major.vertical,
    grid.minor.vertical.filter((_, i) => i % 5 === 0),
  )
  assert.ok(Object.isFrozen(grid.major.horizontal[1]))
  assert.equal(grid.minor.vertical.length + grid.major.vertical.length, 20)
  assert.throws(() => Ruler(1, 0, 2))
  assert.throws(() => inset(canvas.trim, 30))
})

test("Rotating the hatch changes horizontal intercepts and preserves the normal distance", () => {
  const box = Grid(canvas.inner, 6, 5).row
  for (const [slant, intercept] of [
    [55, 7.32464753257],
    [60, 6.92820323028],
    [58, 7.07507042017],
  ] as const) {
    const lines = hatch(box, 180 - slant, 6)
    assert.equal(lines.length, 15)
    const top = lines.map(({ from }) => from).filter((p) => Math.abs(p.y) < 1e-8)
    assert.ok(top.length > 2)
    for (const [i, p] of top.entries()) {
      const next = top[i + 1]
      if (next) close(p.x - next.x, intercept)
    }
    for (const gap of pitch(lines)) close(gap, 6)
    for (const { from, to } of lines) {
      assert.ok(to.y > from.y)
      for (const { x, y } of [from, to]) assert.ok(x >= -1e-8 && x <= 90 + 1e-8 && y >= -1e-8 && y <= 30 + 1e-8)
    }
  }
  assert.equal(hatch(box, 0, 6).length, 4)
  assert.equal(hatch(box, 90, 6).length, 14)
  assert.equal(hatch(box, 0, 6, { x: 10, y: 15 }).length, 5)
  assert.throws(() => hatch(box, 0, 0))
  assert.throws(() => hatch(box, 0, 0.001), /limit/)
})

test("A sweep keeps separate spans in line order and omits the boundary of a concave notch", () => {
  const region: Polygon = {
    closed: true,
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 7, y: 10 },
      { x: 7, y: 4 },
      { x: 3, y: 4 },
      { x: 3, y: 10 },
      { x: 0, y: 10 },
    ],
  }
  const origin = { x: 5, y: 4 }
  const rows = sweep(region, 0, 2, origin)
  assert.deepEqual(
    rows.map(({ index, spans }) => [index, spans.map(({ from, to }) => [from.x, to.x])]),
    [
      [
        -2,
        [
          [0, 3],
          [7, 10],
        ],
      ],
      [
        -1,
        [
          [0, 3],
          [7, 10],
        ],
      ],
      [
        0,
        [
          [0, 3],
          [7, 10],
        ],
      ],
      [1, [[0, 10]]],
    ],
  )
  const reversed = sweep(region, 180, 2, origin)
  assert.deepEqual(reversed[0]?.spans, [
    { from: { x: 10, y: 8 }, to: { x: 7, y: 8 } },
    { from: { x: 3, y: 8 }, to: { x: 0, y: 8 } },
  ])
  const paths = Hatch({ region, origin, angle: 0, step: 2, stroke: "red" })
  const svg = exportSVG(SVG({ canvas, children: paths }))
  assert.equal(paths.length, 7)
  assert.match(svg, /M 7 4 L 10 4/)
  assert.throws(() => sweep(region, 0, 2, origin, 6), /span limit/)
  assert.throws(() => sweep({ closed: true, points: region.points.slice(0, 2) }, 0, 1), /polygon/)
})

test("Circle tangencies vanish and oblique ellipse endpoints satisfy the ellipse equation", () => {
  const center = { x: 5, y: 5 }
  assert.deepEqual(sweep({ center, radius: 5 }, 0, 5), [
    { index: 0, spans: [{ from: { x: 0, y: 5 }, to: { x: 10, y: 5 } }] },
  ])
  const ellipse = { center, rx: 9, ry: 3 },
    origin = { x: -10, y: 20 }
  assert.deepEqual(
    sweep(ellipse, 0, 2, origin).map((row) => row.index),
    [7, 8],
  )
  for (const angle of [0, 33, 90, 135, 270]) {
    const lines = hatch(ellipse, angle, 2, origin)
    for (const gap of pitch(lines)) close(gap, 2)
    for (const { from, to } of lines)
      for (const { x, y } of [from, to]) close(((x - 5) / 9) ** 2 + ((y - 5) / 3) ** 2, 1)
  }
  assert.throws(() => sweep({ center, radius: 0 }, 0, 1), RangeError)
  assert.throws(() => sweep(ellipse, Number.NaN, 1), RangeError)
  assert.throws(() => sweep(ellipse, 0, 1, { x: Infinity, y: 0 }), RangeError)
})

test("Clipped fragments on the same carrier count once in either direction", () => {
  const strokes = [
    { from: { x: 1, y: 0 }, to: { x: 4, y: 0 }, width: 0.4 },
    { from: { x: 30, y: 6 }, to: { x: 16, y: 6 }, width: 0.2 },
    { from: { x: 60, y: 6 }, to: { x: 28, y: 6 }, width: 0.6 },
  ]
  assert.deepEqual(pitch(strokes), [6])
  assert.deepEqual(pitch(strokes, "ink"), [5.5])
  assert.throws(() => pitch([...strokes, { from: { x: 0, y: 0 }, to: { x: 1, y: 1 } }]), /parallel/)
  assert.throws(() => pitch(strokes.slice(1)), /distinct/)
  assert.throws(() => pitch([{ from: { x: 1, y: 1 }, to: { x: 1, y: 1 } }]), /direction/)
})

test("Offset tiles keep direct placements and restart row and column classes", () => {
  const tiles = Tile({ href: "#arch", x: -1, y: 60, ny: 2, nx: 2, d: [29.734, 30] })
  assert.deepEqual(
    tiles.map((node) => node.kind === "element" && [node.attrs.x, node.attrs.y]),
    [
      [-1, 60],
      [28.734, 60],
      [-1, 90],
      [28.734, 90],
    ],
  )
  assert.throws(() => Tile({ href: "#arch", nx: 65536, ny: 65536, d: 1 }), RangeError)
  assert.ok(tiles[0]?.kind === "element" && Object.isFrozen(tiles[0].attrs.class))
  const dash = [1, 2]
  const painted = Tile.X({
    href: "#arch",
    n: 2,
    d: 3,
    "stroke-dasharray": dash,
    fill: ({ col }) => (col === 1 ? "red" : undefined),
  })
  dash[0] = 4
  assert.deepEqual(painted[0]?.kind === "element" && painted[0].attrs["stroke-dasharray"], [1, 2])
  assert.equal(painted[0]?.kind === "element" && painted[0].attrs.fill, "red")
  assert.equal(painted[1]?.kind === "element" && Object.hasOwn(painted[1].attrs, "fill"), false)
  assert.deepEqual(tiles[0]?.kind === "element" && tiles[0].attrs.class, [
    "tile-row-1",
    "tile-row-first",
    "tile-col-1",
    "tile-col-first",
  ])
  assert.throws(() => Tile.X({ href: "#arch", n: 1, d: 1, y: Infinity }), RangeError)
})

test("Placement keys, coordinates and pitch use full precision in millimeters", () => {
  const sheet = Canvas({ width: 6, height: 4, unit: "cm", origin: "center" })
  const path = jsx("path", { d: "M0,0h2 m-2 .61234L2 .61234", stroke: "black", "stroke-width": 0.04 })
  const doc = SVG({
    canvas: sheet,
    children: [
      jsx("defs", { children: jsx("g", { id: "pair", children: path }) }),
      Tile.Y({ href: "#pair", n: 2, d: 1, id: ({ row }) => "row-" + row }),
    ],
  })
  const tree = preRender(doc, { precision: 1 })
  const scene = Scene(tree)
  assert.equal(scene.select("#row-*").length, 2)
  const key = "#row-2/#pair/path"
  const [instance] = scene.select(key)
  assert.equal(instance?.geometryBounds?.y, 30)
  assert.equal(instance?.geometryBounds?.x, 30)
  assert.equal(scene.pitch("#row-2").length, 1)
  for (const gap of scene.pitch(key)) close(gap, 6.1234)
  for (const gap of scene.pitch(key, "ink")) close(gap, 5.7234)
  assert.match(exportSVG(doc, { precision: 1 }), /d="M 0 0 h 2 m -2 0.6 L 2 0.6"/)
  assert.match(exportSVG(doc), /tile-row-1 tile-row-first tile-col-1 tile-col-first tile-col-last/)
  assert.throws(() => exportSVG(SVG({ canvas, children: jsx("path", { d: "M 1 2 L 0" }) })))
})

function unexpected(): never {
  assert.fail("Unexpected iteration")
}

test("Repeat applies key scopes without wrappers or changes to the shared child", () => {
  const child = jsx("path", { id: "./rib", d: "M0 0L1 1" })
  const root = SVG({
    canvas,
    children: [
      Repeat({ n: 2, id: "row", keys: ["a", "b"], children: child }),
      jsx("g", { id: "gallery", children: Repeat({ n: 2, children: child }) }),
      Repeat({ n: 1, children: child }),
    ],
  })
  assert.deepEqual(
    [...preRender(root).ids.keys()],
    ["row-a_rib", "row-b_rib", "gallery", "gallery-0_rib", "gallery-1_rib", "rib-0"],
  )
  assert.equal(exportSVG(root).match(/<g /g)?.length, 1)
  assert.throws(() => Repeat({ n: 2, keys: ["a", "a"], children: child }))
  const grid = Repeat({ id: "cell", nx: 2, ny: 2, children: () => [null, Repeat({ n: 1, children: child })] })
  assert.deepEqual(
    [...preRender(SVG({ canvas, children: grid })).ids.keys()],
    ["cell-0-0-0_rib", "cell-0-1-0_rib", "cell-1-0-0_rib", "cell-1-1-0_rib"],
  )
  const columns = Repeat({ id: "column", nx: 2, ny: 1, children: () => jsx("circle", { id: "../center" }) })
  assert.deepEqual(
    [...preRender(SVG({ canvas, children: columns })).ids.keys()],
    ["column-0_center", "column-1_center"],
  )
  assert.throws(() => Repeat({ nx: -1, ny: 2, children: () => child }), RangeError)
  assert.deepEqual(Repeat({ nx: 3, ny: 0, children: unexpected }), [])
  assert.throws(() => Repeat({ n: 2 ** 32, children: unexpected }), RangeError)
  assert.throws(() => Repeat({ nx: 500, ny: 500, children: unexpected }), /expansion limit/)
  assert.throws(() => Tile.X({ href: "#unit", n: 200001, d: 1 }), /expansion limit/)
  assert.throws(() => Repeat({ nx: 1, ny: 2 ** 32, children: unexpected }), RangeError)
})

test("Geometric widths propagate and reject CSS or Profile changes before export", async () => {
  const draw = SVG(
    {
      params: { weight: param.mm(0.6, [0.1, 1]) },
      profiles: { red: { ".guide": { stroke: "red" } }, bad: { ".guide": { strokeWidth: 1 } } },
      canvas,
    },
    ({ weight }) => [
      jsx("defs", {
        children: jsx("g", {
          id: "rib",
          "stroke-width": geometric(weight, "weight"),
          children: jsx("rect", { id: "inner", class: "guide", width: 2, height: 2 }),
        }),
      }),
      jsx("use", { id: "copy", href: "#rib" }),
    ],
  )
  const a = preRender(draw())
  assert.equal(a.ids.get("copy")?.meta.strokeWidthParam, "weight")
  assert.equal(a.ids.get("inner")?.meta.strokeWidthLocked, true)
  const first = await hashes(a, canvas)
  const red = await hashes(preRender(draw({}, { profile: "red" })), canvas)
  assert.equal(first.geometryHash, red.geometryHash)
  assert.notEqual(first.styleHash, red.styleHash)
  assert.throws(() => exportSVG(draw({}, { profile: "bad" })), /geometric/)
  assert.throws(() => draw({ weight: 4 }))
  assert.throws(
    () =>
      exportSVG(
        SVG({
          canvas,
          children: [
            Style({ rules: { "#frame": { strokeWidth: 1 } } }),
            jsx("rect", { id: "frame", "stroke-width": geometric(0.6) }),
          ],
        }),
      ),
    /geometric/,
  )
})

test("A fitted grid can be drawn locally with center marks and edge lines", () => {
  const { offset, grid } = Grid.local({ x: 1, y: 2, width: 23, height: 34 }, 2, 5)
  assert.deepEqual([offset.x, offset.y], [2.5, 4])
  assert.deepEqual(grid.box, { x: 0, y: 0, width: 20, height: 30 })
  assert.deepEqual(
    grid.border.vertical.map((l) => l.from.x),
    [0, 20],
  )
  assert.deepEqual(
    Grid.ticks(grid.halves.horizontal, true).map((l) => l.from.y),
    [5, 25],
  )
  assert.equal(Grid.ticks(grid.major.horizontal, true).length, 4)
})

test("Geometry points keep coordinate pairs and fit by uniform scaling", () => {
  const map = G.fit({ x: -2, y: 1, width: 4, height: 2 }, { x: 10, y: 2, width: 12, height: 10 })
  assert.deepEqual(map, [3, 0, 0, 3, 16, 1])
  const points = [
    { x: -2, y: 1 },
    { x: 2, y: 3 },
  ].map((p) => G.apply(map, p))
  assert.match(exportSVG(element("svg", { children: element("polyline", { points }) })), /points="10,4 22,10"/)
  assert.throws(() => element("polygon", { points: [{ x: NaN, y: 0 }] }))
  assert.throws(() => G.fit({ x: 0, y: 0, width: 0, height: 2 }, { x: 0, y: 0, width: 1, height: 1 }))
})
