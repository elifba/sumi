import assert from "node:assert/strict"
import { test } from "node:test"
import {
  Canvas,
  Repeat,
  revise,
  convertUnit,
  SVG,
  Style,
  CDATA,
  XMLDecl,
  Comment,
  createElement,
  def,
  element,
  inspectScene,
  exportSVG,
  preRender,
  hashes,
  type Child,
} from "@roktas/sumi"
import { jsxDEV } from "@roktas/sumi/jsx-dev-runtime"
import { jsx, jsxs, Fragment } from "@roktas/sumi/jsx-runtime"

const canvas = Canvas({ width: 90, height: 60 })
function drawing(children: Child) {
  return SVG({ canvas, children })
}

test("Canvas uses positioned trim, inner and bleed boxes", () => {
  const sheet = Canvas({ width: 10, height: 20, margin: [1, 2, 3, 4], bleed: [2, 1] })
  assert.deepEqual(sheet.inner, { x: 0, y: 0, width: 4, height: 16 })
  assert.deepEqual(sheet.trim, { x: -4, y: -1, width: 10, height: 20 })
  assert.match(exportSVG(SVG({ canvas: sheet })), /width="12mm" height="24mm" viewBox="-5 -3 12 24"/)
  assert.equal(convertUnit(72, "pt", "in"), 1)
  assert.equal(sheet.toUnit(1, "in"), 25.4)
  const position: [number, number] = [1, 2]
  const shifted = Canvas({ width: 8, height: 9, origin: position })
  position[1] = 7
  assert.deepEqual(shifted.origin, [1, 2])
  assert.throws(() => Canvas({ width: 2, height: 4, margin: 1 }), RangeError)
  assert.throws(() => Canvas({ width: 1, height: 1, bleed: NaN }), RangeError)
})

test("Reused authored nodes keep independent IDs, anchors and source locations", () => {
  const source = { fileName: "shape.tsx", lineNumber: 2, columnNumber: 3 }
  const classes = ["mark"]
  const shared = jsxDEV("circle", { id: "./rib", class: classes }, undefined, false, source)
  classes.push("extra")
  const groups = ["left", "right"].map((id) => jsx("g", { id, children: [shared, jsx("use", { href: "#./rib" })] }))
  const root = drawing(groups)
  const { ids } = preRender(root)
  assert.equal(ids.get("left_rib")?.meta.stableKey, "#left_rib")
  assert.deepEqual(ids.get("right_rib")?.meta.source, source)
  assert.equal(ids.get("left")?.meta.fillable, true)
  assert.deepEqual(shared, { kind: "element", tag: "circle", attrs: { id: "./rib", class: ["mark"] }, children: [] })
  assert.ok(Object.isFrozen(shared))
  assert.match(exportSVG(root), /<use href="#right_rib"\/>/)
  assert.equal(exportSVG(root), exportSVG(root))
})

test("Repeat preserves intrinsic and component locations through revisions", () => {
  const inner = { fileName: "mark.tsx", lineNumber: 8, columnNumber: 12 }
  const outer = { ...inner, lineNumber: 14 }
  const mark = jsxDEV("circle", { id: "./mark", r: 1 }, undefined, false, inner)
  const shared = jsxDEV(() => mark, {}, undefined, false, outer)
  const label = jsxDEV(() => element("text", { id: "./label" }), {}, undefined, false, outer)
  const copies = Repeat({ id: "row", n: 2, children: [shared, label] })
  const revised = copies.map((node) => (node.kind === "element" ? revise(node, {}) : node))
  const { ids } = preRender(drawing(revised))
  assert.deepEqual(ids.get("row-0_mark")?.meta.source, inner)
  assert.deepEqual(ids.get("row-1_label")?.meta.source, outer)
  assert.deepEqual(copies[0], mark)
  assert.ok(Object.isFrozen(ids.get("row-0_mark")?.meta.source))
  assert.ok(preRender(drawing(shared)).ids.has("mark"))
})

test("Reference checks count anonymous descendants and repeated expansions", () => {
  const ref = element("use", { href: "#unit" })
  const cycle = element("g", { id: "unit", children: element("g", { children: ref }) })
  assert.throws(() => preRender(drawing(cycle)), /Cyclic SVG reference/)
  let nested = element("circle", { r: 1 })
  for (let i = 0; i < 126; i++) nested = element("g", { children: nested })
  preRender(drawing(nested))
  assert.throws(() => preRender(drawing(element("g", { children: nested }))), RangeError)
  const unit = element("g", { id: "unit", children: Array(500).fill(element("circle", { r: 1 })) })
  assert.throws(() => preRender(drawing([unit, Array(400).fill(ref)])), /SVG expansion limit/)
})

test("Mixed XML content, zero, namespaces, scoped selectors and ordered styles", () => {
  const source = { fileName: "draw.tsx", lineNumber: 1, columnNumber: 2 }
  const root = SVG({
    canvas,
    "xmlns:xlink": "http://www.w3.org/1999/xlink",
    children: [
      jsxs("g", {
        id: "panel",
        children: [
          Style({ rules: { "#./dot": { fill: "blue", dash: "dashed" } } }),
          jsx("circle", { id: "./dot" }),
          createElement("use", {
            key: "ignore",
            __source: source,
            __self: {},
            class: ["first", false, "last"],
            "xlink:href": "#./dot",
            id: "copy",
          }),
        ],
      }),
      jsx("title", { children: ["A < ", 0, [null, false, undefined, CDATA({ children: " & B " })]] }),
    ],
  })
  const doc = Fragment({ children: [XMLDecl({}), Comment({ children: "note" }), root] })
  const svg = exportSVG(doc)
  assert.ok(svg.startsWith('<?xml version="1.0"?>\n<!--note-->\n'))
  assert.match(
    svg,
    /<title>A &lt; 0<!\[CDATA\[ & B \]\]><\/title>\n  <style>\n    #panel_dot \{\n      fill: blue;\n      stroke-dasharray: 4 2;/,
  )
  assert.match(svg, /<use id="copy" xlink:href="#panel_dot" class="first last"\/>/)
  assert.deepEqual(preRender(doc).ids.get("copy")?.meta.source, source)
})

test("A group combines fillability from a shape and a local use", () => {
  const shape = jsx("line", { id: "bar", x2: 3 })
  const root = SVG({
    canvas,
    children: [
      jsx("defs", { children: shape }),
      jsx("g", { id: "both", children: [jsx("rect", { width: 2, height: 2 }), jsx("use", { href: "#bar" })] }),
    ],
  })
  const tree = preRender(root)
  assert.equal(tree.ids.get("bar")?.meta.fillable, false)
  assert.equal(tree.ids.get("both")?.meta.fillable, "mixed")
})

test("Validation runs before public serialization", () => {
  const circle = jsx("circle", { id: "dot" })
  for (const child of [
    jsx("circle", { "stroke-wdith": 3 }),
    jsx("rect", { style: "fill:red" }),
    jsx("use", { "xlink:href": "#dot" }),
    jsx("g", { id: "wrong_id" }),
    jsx("g", { id: "../escape" }),
    [circle, circle],
    jsx("circle", { children: circle }),
    jsx("use", { href: "#absent" }),
    jsx("g", { id: "loop", children: jsx("use", { href: "#loop" }) }),
    jsx("circle", { r: Infinity }),
    jsx("circle", { r: -1 }),
    Style({ rules: { ".a": { dash: [0] } } }),
    Comment({ children: "--" }),
    jsx("title", { children: CDATA({ children: "]]>" }) }),
  ])
    assert.throws(() => exportSVG(drawing(child)))
  assert.throws(() => exportSVG([drawing([]), drawing([])]), /prolog/)
  assert.throws(() => exportSVG(drawing([]), { precision: 101 }), RangeError)
})

test("Namespace declarations have a stable order and never change scene geometry", async () => {
  const prefixes = { "xmlns:sodipodi": "urn:s", "xmlns:inkscape": "urn:i", "xmlns:_": "urn:a" }
  const forward = SVG({ canvas, ...prefixes })
  const backward = SVG({ canvas, ...Object.fromEntries(Object.entries(prefixes).toReversed()) })
  const svg = exportSVG(forward)
  assert.equal(svg, exportSVG(backward))
  assert.match(svg, /xmlns="[^"]+"\s+xmlns:_="urn:a"\s+xmlns:inkscape="urn:i"\s+xmlns:sodipodi="urn:s"/)
  assert.deepEqual(await hashes(preRender(forward), canvas), await hashes(preRender(SVG({ canvas })), canvas))
})

test("Numbers round the shortest decimal with ties away from zero", () => {
  const root = drawing(jsx("polygon", { points: [1.005, -1.005, -0, 1e-8, 20, 1e21] }))
  assert.match(exportSVG(root, { precision: 2 }), /points="1.01 -1.01 0 0 20 1000000000000000000000"/)
  assert.match(exportSVG(root, { precision: 100 }), /0.00000001/)
  const exact = drawing(jsx("polygon", { points: [-2.125, 0.001, -0, 1e-7, 1e20, 1e21] }))
  assert.match(
    exportSVG(exact, { precision: 3 }),
    /points="-2.125 0.001 0 0 100000000000000000000 1000000000000000000000"/,
  )
})

test("The 120 code point limit includes escaped attributes and indentation", () => {
  const line = '  <g class=""/>'
  const content = "😀".repeat(120 - line.length - 5) + "&"
  const single = exportSVG(drawing(jsx("g", { class: content })))
  assert.ok(single.includes('  <g class="' + content.slice(0, -1) + '&amp;"/>'))
  assert.match(exportSVG(drawing(jsx("g", { class: content + "a" }))), /\n  <g\n    class=".+?"\n  \/>\n/)
})

function scene(id: string, r: number, fill: string, alternate: string) {
  const doc = drawing([
    jsx("defs", { children: jsx("circle", { id, r }) }),
    Style({ rules: { "#copy": { fill }, ".dot": { fill: alternate } } }),
    jsx("use", { id: "copy", class: ["dot", id], href: "#" + id }),
  ])
  return hashes(preRender(doc), canvas)
}

test("Scene hashes include resolved references and ignore IDs, classes and ineffective paint edits", async () => {
  const first = await scene("one", 1, "red", "green")
  assert.deepEqual(await scene("two", 1, "red", "purple"), first)
  const moved = await scene("one", 2, "red", "green")
  assert.notEqual(moved.geometryHash, first.geometryHash)
  assert.equal(moved.styleHash, first.styleHash)
  const painted = await scene("one", 1, "blue", "green")
  assert.notEqual(painted.styleHash, first.styleHash)
  assert.equal(painted.geometryHash, first.geometryHash)
})

test("Definitions resolve at the call site and hoist once before typed styles", () => {
  const dot = def(jsx("circle", { id: "./dot", r: 1 }))
  const pair = def(
    element("g", {
      id: "pair",
      children: [dot, jsx("use", { href: "#./dot" }), dot, jsx("use", { href: "#./dot", x: 4 })],
    }),
  )
  const doc = drawing([
    jsx("defs", { children: jsx("path", { id: "line", d: "M0 0 L1 2" }) }),
    Style({ rules: { "*": { fill: "blue" } } }),
    jsx("g", { children: [pair, pair, jsx("use", { href: "#pair" })] }),
  ])
  const svg = exportSVG(doc)
  assert.equal(svg.match(/<defs>/g)?.length, 1)
  assert.equal(svg.match(/id="pair_dot"/g)?.length, 1)
  assert.ok(svg.indexOf('id="pair"') < svg.indexOf('id="pair_dot"'))
  assert.ok(svg.indexOf("</defs>") < svg.indexOf("<style>"))
  assert.equal(inspectScene(doc).select("#pair_dot").length, 2)
  for (const side of ["left", "right"]) {
    const tree = preRender(drawing(jsx("g", { id: side, children: [dot, jsx("use", { href: "#./dot" })] })))
    assert.equal(tree.ids.get(side + "_dot")?.tag, "circle")
  }
  assert.throws(() => exportSVG(drawing([dot, def(jsx("circle", { id: "dot", r: 2 }))])), /Conflicting definition/)
  assert.throws(() => exportSVG(drawing([dot, jsx("circle", { id: "dot", r: 1 })])), /Duplicate ID/)
  assert.throws(() => def(jsx("circle", { r: 1 })), /ID/)
})
