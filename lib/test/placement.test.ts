import assert from "node:assert/strict"
import { test } from "node:test"
import { Canvas, SVG, Tile, tileIndices, def, exportSVG, hashes, Scene, renderSVG } from "@elifba/sumi"
import { element } from "@elifba/sumi/core"
import { parse, include } from "@elifba/sumi/derender"

const canvas = Canvas({ width: 210, height: 297 })
function placements(id: string, width = 180) {
  return renderSVG(
    SVG({
      canvas,
      children: [
        element("defs", {
          children: include(
            '<svg xmlns:_="urn:test"><g style="display:none"><g id="shape" _:width="29.734"><path id="shape.outline" d="M0 0H29.734V30H0Z"/></g></g></svg>',
            "#shape",
          ),
        }),
        element("g", {
          id: "Main",
          transform: "translate(15 28.5) translate(0 5)",
          children: [
            def(element("clipPath", { id, children: element("rect", { width, height: 240 }) })),
            element("g", {
              id: "Tile",
              "clip-path": "url(#" + id + ")",
              children: Tile({ href: "#shape", ny: 8, nx: 7, d: [29.734, 30] }),
            }),
          ],
        }),
      ],
    }),
  )
}

test("A crop resolves as geometry with a stable hash across ID changes", async () => {
  const tree = placements("Crop")
  const original = await hashes(tree, canvas)
  const renamed = await hashes(placements("Print"), canvas)
  assert.deepEqual(original, renamed)
  assert.notEqual(original.geometryHash, (await hashes(placements("Crop", 181), canvas)).geometryHash)
  assert.match(tree.svg, /clip-path="url\(#Crop\)"/)
  assert.equal(tree.ids.get("Tile")?.children.length, 56)
  const scene = Scene(tree)
  const positions = scene.select("#shape")
  assert.equal(positions.length, 56)
  assert.equal(scene.select("#shape.outline").length, 56)
  assert.equal(positions[0]?.geometryBounds?.y, 33.5)
  assert.equal(positions[0]?.geometryBounds?.x, 15)
  assert.equal(positions.at(-1)?.geometryBounds?.y, 243.5)
  assert.equal(positions.at(-1)?.geometryBounds?.x, 193.404)
  assert.deepEqual(scene.select("#Tile")[0]?.inkBounds, { x: 15, y: 33.5, width: 180, height: 240 })
  assert.equal(scene.clearance("#shape.outline", "trim", "ink").at(-1), 15)
  assert.deepEqual(scene.inventory().print.swatches, ["black"])
  assert.throws(
    () => renderSVG(SVG({ canvas, children: [element("g", { id: "x" }), element("g", { "clip-path": "url(#x)" })] })),
    /clipPath/,
  )
  assert.throws(() => parse('<svg><g clip-path="url(https://example.test/)"/></svg>'))
})

test("Transform syntax and rounding agree across authored and external shapes", () => {
  for (const transform of [
    "scale()",
    "translate(1,)",
    "matrix(1,2)",
    "rotate(90 1)",
    "scale(2),",
    "skewX(Infinity)",
    "rotate(30) bad",
  ]) {
    assert.throws(() => renderSVG(SVG({ canvas, children: element("g", { transform }) })))
    assert.throws(() => parse(`<svg><g transform="${transform}"/></svg>`))
  }
  const doc = parse('<svg><g transform="translate(0.55555 2) rotate(90)"/></svg>')
  assert.match(renderSVG(doc).svg, /translate\(0.5556 2\) rotate\(90\)/)
})

test("Polygon and polyline measurements use the original coordinate pairs under transforms", () => {
  const tree = renderSVG(
    SVG({
      canvas,
      children: element("polygon", {
        id: "shape",
        points: [1.00004, 2, null, false, "4,2", 1.00004, 8],
        transform: "scale(1000)",
      }),
    }),
    { precision: 4 },
  )
  assert.match(tree.svg, /points="1 2 4,2 1 8"/)
  const shape = Scene(tree).select("#shape")[0]
  assert.equal(shape?.geometryBounds?.x, 1.00004 * 1000)
  assert.equal(shape?.geometryBounds?.height, 6000)
  assert.deepEqual(shape?.inkBounds, shape?.geometryBounds)
  const lines = Scene(
    parse(`<svg width="20mm" height="10mm" viewBox="0 0 20 10">
    <polyline class="rule" points="1,2 4,2 10,2" stroke="red"/>
    <polyline class="rule" points="1,5 4,5 10,5" stroke="red"/>
  </svg>`),
  )
  assert.deepEqual(lines.nodes[0]?.geometryBounds, { x: 1, y: 2, width: 9, height: 3 })
  assert.deepEqual(lines.pitch(".rule"), [3])
  assert.throws(() => parse('<svg><polygon points="1,2 3"/></svg>'))
})

test("A mask resolves its region and paint in separate coordinate systems", () => {
  const scene = Scene(
    parse(`<svg width="100mm" height="50mm" viewBox="0 0 100 50">
      <defs fill="white">
        <mask id="crop" x="25%" y="0" width="50%" height="100%">
          <rect x="1" y="6" width="30" height="4"/>
        </mask>
        <mask id="half" x="0" y="0" width=".75" height="1" maskContentUnits="objectBoundingBox">
          <rect x=".5" width=".5" height="1" fill="#fff"/>
        </mask>
        <clipPath id="strip" clipPathUnits="objectBoundingBox"><rect y=".5%" width="1%" height="1%"/></clipPath>
      </defs>
      <rect id="a" x="10" y="5" width="20" height="10" mask="url(#crop)" transform="translate(2 1) scale(2)"/>
      <rect id="b" x="20" y="10" width="20" height="12" mask="url(#half)" clip-path="url(#strip)"/>
      <rect id="c" width="12" height="8" mask="url(#half)" transform="translate(80 0) scale(-1 1)"/>
    </svg>`),
  )
  assert.deepEqual(scene.select("#a")[0]?.inkBounds, { x: 32, y: 13, width: 20, height: 8 })
  assert.deepEqual(scene.select("#b")[0]?.inkBounds, { x: 30, y: 13, width: 5, height: 6 })
  assert.deepEqual(scene.select("#c")[0]?.inkBounds, { x: 71, y: 0, width: 3, height: 8 })
  assert.deepEqual(scene.inventory().print.swatches, ["black"])
})

test("Renderer-dependent mask extents leave the target geometry available", () => {
  const scene = Scene(
    parse(`<svg width="100mm" height="50mm" viewBox="0 0 100 50">
      <defs>
        <mask id="mixed" maskUnits="userSpaceOnUse" x="0" y="0" width="35" height="30" maskContentUnits="objectBoundingBox">
          <rect x=".5" width=".5" height="1" fill="#fff"/>
        </mask>
        <mask id="percent" maskContentUnits="objectBoundingBox">
          <rect x="50%" width="50%" height="100%" fill="white"/>
        </mask>
      </defs>
      <rect id="a" x="20" y="10" width="20" height="12" mask="url(#mixed)"/>
      <rect id="b" x="20" y="10" width="20" height="12" mask="url(#percent)"/>
    </svg>`),
  )
  assert.equal(scene.contains("#a", "#b")[0]?.contains, true)
  assert.equal(scene.distance("#a", "#b", "ink")[0]?.distance, "needs-dom")
  assert.equal(scene.inventory().print.inkBounds, "incomplete")
})

test("Nested viewports resolve percentages in their own viewBox before alignment", () => {
  const scene = Scene(
    parse(`<svg width="200mm" height="100mm" viewBox="0 0 200 100">
    <g transform="translate(2 3)">
      <svg x="10%" y="5%" width="50%" height="40" viewBox="5 -5 20 20" preserveAspectRatio="xMaxYMid meet">
        <rect id="inner" x="5" y="-5" width="50%" height="25%"/>
      </svg>
    </g>
  </svg>`),
  )
  assert.deepEqual(scene.select("#inner")[0]?.geometryBounds, { x: 82, y: 8, width: 20, height: 10 })
  assert.equal(scene.nodes[0]?.boundsKind.geometry, "analytic")
  assert.deepEqual(scene.nodes[0]?.inkBounds, { x: 82, y: 8, width: 20, height: 10 })
})

test("A nested viewport clips before viewBox alignment unless overflow is visible", () => {
  const scene = Scene(
    parse(`<svg width="100mm" height="100mm" viewBox="0 0 100 100">
      <g transform="translate(2 3) scale(2)">
        <svg x="5" y="6" width="20" height="10" viewBox="0 0 10 10">
          <rect id="cropped" x="-7" y="-1" width="24" height="14"/>
        </svg>
        <svg x="5" y="6" width="20" height="10" viewBox="0 0 10 10" overflow="visible">
          <rect id="full" x="-7" y="-1" width="24" height="14"/>
        </svg>
      </g>
    </svg>`),
  )
  const full = { x: 8, y: 13, width: 48, height: 28 }
  assert.deepEqual(scene.select("#full")[0]?.inkBounds, full)
  assert.deepEqual(scene.select("#cropped")[0]?.geometryBounds, full)
  assert.deepEqual(scene.select("#cropped")[0]?.inkBounds, { x: 12, y: 15, width: 40, height: 20 })
})

test("Each use sizes its symbol viewport independently", () => {
  const scene = Scene(
    parse(`<svg width="200mm" height="100mm" viewBox="0 0 200 100">
    <defs>
      <symbol id="tile" viewBox="0 0 10 5" preserveAspectRatio="none">
        <rect id="cell" x="2" y="1" width="3" height="3"/>
      </symbol>
    </defs>
    <use href="#tile" x="90" y="10" width="20" height="20"/>
    <use href="#tile" y="30" width="40" height="10"/>
  </svg>`),
  )
  assert.deepEqual(
    scene.select("#cell").map((node) => node.geometryBounds),
    [
      { x: 94, y: 14, width: 6, height: 12 },
      { x: 8, y: 32, width: 12, height: 6 },
    ],
  )
  assert.deepEqual(scene.inventory().print.inkBounds, { x: 8, y: 14, width: 92, height: 24 })
})

test("Viewports, ancestor transforms and use offsets compose before measuring curves", () => {
  const svg = parse(
    '<svg width="200mm" height="100mm" viewBox="0 0 50 50"><defs><path id="a" d="M0 0 Q5 8 10 0"/></defs><g transform="translate(5,2) rotate(90)"><use href="#a" x="3"/></g></svg>',
  )
  const scene = Scene(svg)
  assert.deepEqual(scene.select("#a")[0]?.geometryBounds, { x: 52, y: 10, width: 8, height: 20 })
  const doc = parse(
    '<svg width="100mm" height="50mm" viewBox="0 0 50 50" preserveAspectRatio="none"><path id="arc" d="M0 0A10 5 0 0 1 20 0"/></svg>',
  )
  assert.deepEqual(Scene(doc).select("#arc")[0]?.geometryBounds, { x: 0, y: -5, width: 40, height: 5 })
  const rotated = SVG({
    canvas,
    children: element("path", {
      id: "p",
      transform: "translate(1.123456 0) rotate(90) scale(2)",
      d: "M0 0L10 0M0 3L10 3",
    }),
  })
  const tree = renderSVG(rotated, { precision: 1 })
  assert.match(tree.svg, /translate\(1.1 0\)/)
  assert.deepEqual(Scene(tree).pitch("#p"), [6])
  assert.equal(Scene(tree).select("#p")[0]?.geometryBounds?.x, 1.123456 - 6)
})

test("Tile fills the remaining span when the final block omits its count", () => {
  const fit = { fit: "complete" } as const
  const last = { dy: 60 }
  const blocks = [{ count: 3, dy: 30 }, last]
  assert.deepEqual(Tile.rows(150, blocks, fit)[1], { block: last, y: 90, ny: 1 })
  assert.equal(Tile.rows(149, blocks, fit)[1]?.ny, 0)
  assert.equal(Tile.rows(150, blocks)[1]?.ny, 2)
  assert.equal(Tile.rows(240, [{ dy: 18 }], fit)[0]?.ny, 13)
  assert.equal(Tile.rows(0.3, [{ dy: 0.1 }], fit)[0]?.ny, 3)
  assert.throws(() => Tile.rows(150, [last, last]), /last block/)
  assert.throws(() => Tile.rows(1, [{ dy: Number.MIN_VALUE }]), RangeError)
})

test("Tile reports direct occupied indices across runs and includes starts on the crop edge", () => {
  const blocks = [
    { count: 2, dy: 20 },
    { count: 3, dy: 10 },
    { count: 1, dy: 5 },
  ]
  assert.deepEqual(
    Tile.rows(50, blocks).map(({ y, ny }) => [y, ny]),
    [
      [0, 2],
      [40, 2],
      [70, 0],
    ],
  )
  assert.deepEqual(
    Tile.rows(50, blocks, { fit: "complete" }).map(({ ny }) => ny),
    [2, 1, 0],
  )
  const fractional = [{ count: 4, dy: 0.1 }]
  assert.equal(Tile.rows(0.3, fractional, { fit: "complete" })[0]?.ny, 3)
  assert.equal(Tile.rows(0.29999, fractional, { fit: "complete" })[0]?.ny, 2)
  assert.equal(Tile.rows(0.3, fractional)[0]?.ny, 4)
  assert.equal(Tile.rows(0.29999, fractional)[0]?.ny, 3)
  assert.throws(() => Tile.rows(10, [{ count: 1, dy: 0 }]), RangeError)
  const { root } = renderSVG(
    SVG({
      canvas,
      children: [
        Tile({ def: "dot", nx: 2, ny: 1, d: 4, children: element("circle", { r: 1 }) }),
        Tile({ href: "#dot", nx: 3, ny: 2, d: 5 }),
        element("g", { children: Tile.Y({ href: "#dot", n: 5, d: 1 }) }),
        element("use", { href: "#dot", class: "tile-col-8" }),
      ],
    }),
  )
  assert.deepEqual(tileIndices(root, "row"), [1, 2])
  assert.deepEqual(tileIndices(root, "col"), [1, 2, 3])
})

test("Tile doc callback attaches local guidance to selected placements only (X17)", () => {
  const drawing = SVG({
    canvas,
    children: Tile.X({
      def: "dot",
      n: 2,
      d: 10,
      id: ({ col }) => `dot-${col}`,
      doc: ({ col }) => (col === 1 ? "Model" : undefined),
      children: element("circle", { r: 2 }),
    }),
  })
  const scene = Scene(drawing)
  assert.deepEqual(
    scene.doc("#dot-1").map((entry) => entry.text),
    ["Model"],
  )
  assert.deepEqual(scene.doc("#dot-2"), [])
  assert.throws(
    () =>
      exportSVG(
        SVG({
          canvas,
          children: Tile.X({
            def: "bad",
            n: 1,
            d: 10,
            // @ts-expect-error Verify runtime rejects non-string doc callback results.
            doc: () => 42,
            children: element("circle", { r: 2 }),
          }),
        }),
      ),
    /Expected plain text for doc/,
  )
})
