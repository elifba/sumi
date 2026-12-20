import assert from "node:assert/strict"
import { test } from "node:test"
import { Canvas, SVG, element, geometric, inspectScene, renderSVG } from "@roktas/sumi"
import { decodeScene } from "@roktas/sumi/wire"
import { evaluate } from "@roktas/sumi/derender"

const canvas = Canvas({ width: 100, height: 50 })
function drawing(x: number) {
  return renderSVG(
    SVG({
      canvas,
      children: element("path", {
        id: "detail",
        transform: "scale(1000)",
        d: "M" + x + " 0 L0.04 0.02",
        stroke: "black",
        "stroke-width": geometric(0.001, "weight"),
      }),
    }),
  )
}

test("A snapshot retains sub-precision motion and locked width before SVG serialization", () => {
  const a = drawing(0.01),
    b = drawing(0.01004)
  assert.equal(a.svg, b.svg)
  const scene = inspectScene(b)
  const snapshot = scene.snapshot({ sourceSha256: "a".repeat(64), inputsSha256: "0".repeat(64) })
  const first = inspectScene(a).snapshot().nodes[1]?.segments?.[0]?.fromMm
  const second = snapshot.nodes[1]
  assert.ok(first && second)
  assert.equal(first.x, 10)
  const start = second.segments?.[0]?.fromMm
  assert.ok(start && Math.abs(start.x - first.x - 0.04) < 1e-12)
  assert.equal(second.strokeWidthMm, 1)
  assert.equal(second.strokeWidthParam, "weight")
  assert.deepEqual(snapshot.canvas.viewBox, [0, 0, 100, 50])
  const json = JSON.stringify(snapshot)
  assert.equal(JSON.stringify(decodeScene(JSON.parse(json))), json)
  assert.equal(snapshot.sourceSha256, "a".repeat(64))
  assert.equal(snapshot.inputsSha256, "0".repeat(64))
  assert.equal(second.parent, "/svg")
  second.style.stroke = "red"
  assert.equal(scene.snapshot().nodes[1]?.style.stroke, "black")
})

test("Repeated placements inherit paint independently and keep their own coordinates", () => {
  const { nodes } = inspectScene(
    evaluate(`<svg width="20mm" height="10mm" viewBox="0 0 20 10">
      <defs><g id="unit"><circle r="1" cx="2" cy="3"/></g></defs>
      <g fill="red" opacity="0.5">
        <use href="#unit"/><use href="#unit" x="4"/>
        <use href="#unit" x="8" fill="blue"/><use href="#unit" x="12"/>
      </g>
    </svg>`),
  ).snapshot()
  const dots = nodes.filter((node) => node.tag === "circle")
  assert.deepEqual(
    dots.map((node) => node.style.fill),
    ["red", "red", "blue", "red"],
  )
  assert.deepEqual(
    dots.map((node) => node.geometryBboxMm?.x),
    [1, 5, 9, 13],
  )
  assert.ok(dots.every((node) => node.style.opacity === undefined))
})

test("Reusable paths keep document-space control points, arc axes, subpaths and inherited paint", () => {
  const scene = inspectScene(
    evaluate(`<svg width="20mm" height="10mm" viewBox="0 0 10 5">
    <defs><path id="shape" d="M1 0 C2 0 2 3 1 3 Z M1 0 A1 1 0 0 1 0 1"/></defs>
    <g fill="red"><use id="first" href="#shape"/><use id="second" href="#shape" x="4" fill="blue"/></g>
  </svg>`),
  )
  const result = scene.snapshot()
  const copies = result.nodes.filter((n) => n.id === "shape")
  assert.deepEqual(
    copies.map((n) => [n.stableKey, n.parent, n.style.fill]),
    [
      ["#first/#shape", "#first", "red"],
      ["#second/#shape", "#second", "blue"],
    ],
  )
  const edges = copies[1]?.segments
  assert.ok(edges)
  assert.deepEqual(
    edges.map((e) => [e.command, e.start]),
    [
      ["C", true],
      ["Z", false],
      ["A", true],
    ],
  )
  assert.deepEqual(edges[0]?.bezier, { firstMm: { x: 12, y: 0 }, lastMm: { x: 12, y: 6 } })
  const arc = edges[2]?.arc
  assert.ok(arc && arc.sweep && !arc.large)
  assert.ok(Math.hypot(arc.centerMm.x - 8, arc.centerMm.y) < 1e-12)
  assert.deepEqual(arc.uMm, { x: 2, y: 0 })
  assert.deepEqual(arc.vMm, { x: 0, y: 2 })
  assert.equal(result.nodes[0]?.origin, "derendered")
})

test("Equal bounds cannot conceal a diagonal reversal", () => {
  const scene = inspectScene(
    SVG({
      canvas,
      children: [element("line", { x1: 0, y1: 0, x2: 5, y2: 5 }), element("line", { x1: 0, y1: 5, x2: 5, y2: 0 })],
    }),
  )
  const [, a, b] = scene.snapshot().nodes
  assert.deepEqual(a?.geometryBboxMm, b?.geometryBboxMm)
  assert.notDeepEqual(a?.pointsMm, b?.pointsMm)
})

test("Text spans keep their own style and parent when font metrics are unavailable", () => {
  const scene = inspectScene(
    evaluate(
      '<svg width="30mm" height="10mm"><text id="line" fill="navy">A<tspan id="word" font-size="12">B</tspan></text></svg>',
    ),
  )
  const [, line, word] = scene.snapshot().nodes
  assert.equal(line?.text, "A")
  assert.equal(word?.text, "B")
  assert.equal(word?.parent, "#line")
  assert.equal(word?.style.fill, "navy")
  assert.equal(word?.style["font-size"], "12")
  assert.equal(word?.bboxKind.geometry, "unknown")
})

test("The thin decoder rejects malformed evidence at each schema boundary", () => {
  const valid = inspectScene(drawing(0.01)).snapshot()
  const [root, item] = valid.nodes
  assert.ok(root && item)
  const bad = [
    { ...valid, schemaVersion: "sumi.scene/2" },
    { ...valid, inputsSha256: "1234" },
    { ...valid, previewPNG: "data:image/svg+xml,<svg/>" },
    { ...valid, sourceSha256: undefined },
    { ...valid, nodes: [] },
    { ...valid, extra: 1 },
    { ...valid, canvas: { ...valid.canvas, mmToPDF: [1, 2] } },
    { ...valid, canvas: { ...valid.canvas, inner: { ...valid.canvas.inner, x: Infinity } } },
    ...[
      { ...item, parent: "#missing" },
      { ...item, stableKey: root.stableKey },
      { ...item, geometryBboxMm: { ...item.geometryBboxMm, w: -1 } },
      { ...item, style: { stroke: "black", other: 1 } },
      { ...item, segments: [{ ...item.segments?.[0], command: "C" }] },
      { ...item, segments: [{ ...item.segments?.[0], start: false }] },
      { ...item, segments: [{ ...item.segments?.[0], command: "Z" }] },
      { ...item, segments: [{ ...item.segments?.[0], toMm: { x: NaN, y: 0 } }] },
      { ...item, pointsMm: Array(1) },
      { ...item, strokeWidthParam: null },
      { ...item, bboxKind: { ...item.bboxKind, geometry: "unknown" } },
    ].map((node) => ({ ...valid, nodes: [root, node] })),
  ]
  for (const input of bad) assert.throws(() => decodeScene(input), TypeError)
  const { nodes, ...missing } = valid
  assert.throws(() => decodeScene(missing), /Missing field .*nodes/)
  assert.equal(nodes.length, 2)
})
