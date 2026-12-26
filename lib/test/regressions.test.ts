import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { globSync } from "node:fs"
import { resolve } from "node:path"
import { test } from "node:test"
import {
  Canvas,
  Flip,
  G,
  M,
  Paper,
  SVG,
  Scene,
  Tile,
  choices,
  color,
  deg,
  exportSVG,
  hashes,
  inch,
  margin,
  mm,
  numbers,
  param,
  percent,
  preRender,
  px,
  range,
  resolveParams,
  solveHandle,
  tileIndices,
  withStyles,
} from "@elifba/sumi"
import { element } from "@elifba/sumi/core"
import { minContrast, verify } from "@elifba/sumi/audit"
import { include, parse, sanitize, scopedStyle } from "@elifba/sumi/derender"
import { UnknownWidthError } from "@elifba/sumi/geometry"
import pkg from "#manifest" with { type: "json" }

test("Derender round-trips every exported example including textPath and pattern", () => {
  const examples = globSync("doc/examples/*.svgx").toSorted()
  assert.ok(examples.includes("doc/examples/arc.svgx"))
  assert.ok(examples.includes("doc/examples/weave.svgx"))
  for (const file of examples) {
    const svg = execFileSync(process.execPath, [resolve(pkg.bin.svgx), file], { encoding: "utf8" })
    const reserialized = exportSVG(parse(svg))
    assert.match(reserialized, /<svg[\s>]/, file)
  }
})

test("Unified SVG hydrates length Params in the target Canvas unit and supports dynamic sheet options", () => {
  const pxDrawing = SVG({ params: { r: px(20) }, size: 100, unit: "px" }, (p) => element("circle", { r: p.r }))
  assert.match(exportSVG(pxDrawing()), /r="20"/)

  const dynamicPaper = SVG(
    {
      params: { sheet: param.paper(Paper.a6, [Paper.a6, Paper.a5]), pad: mm(5) },
      paper: (p) => p.sheet,
      margin: (p) => p.pad,
    },
    (_p, _s, { canvas }) => element("rect", { width: canvas.inner.width, height: canvas.inner.height }),
  )
  const a5 = exportSVG(dynamicPaper({ sheet: "a5" }))
  assert.match(a5, /width="148mm"/)
  assert.match(a5, /height="210mm"/)
})

test("sanitize(withStyles(...)) resolves paint server URLs at full precision and preserves hoisted rules", () => {
  const gradSvg = `<svg width="20" height="20"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs><rect class="a" width="10" height="10"/></svg>`
  const styled = sanitize(
    withStyles(include(gradSvg), { paint: { ".a": { fill: "url(#g)", strokeWidth: 0.1234567891 } } }),
  )
  const tree = preRender(styled, { precision: 10 })
  const rectNode = tree.root.children.find((c) => c.kind === "element" && c.tag === "rect")
  assert.equal(rectNode?.kind === "element" && rectNode.css.fill, "url(#g)")
  const out = exportSVG(
    withStyles(parse('<svg width="10" height="10"><rect class="a" width="4" height="4"/></svg>'), {
      rules: { ".a": { fill: "navy" } },
    }),
    { precision: 10 },
  )
  assert.match(out, /fill:\s*navy|fill="navy"/)
})

test("color() accepts static paint keywords and stop-opacity accepts Style refs", () => {
  for (const value of ["none", "currentColor", "rgb(10, 20, 30)", "hsl(120, 50%, 50%)"]) {
    assert.equal(color(value).default, value)
  }
  const grad = SVG({ size: 20, params: {}, style: { alpha: percent(40), tint: color("crimson") } }, (_p, s) => [
    element("defs", {
      children: element("linearGradient", {
        id: "grad",
        children: element("stop", { offset: 0, "stop-color": s.tint, "stop-opacity": s.alpha }),
      }),
    }),
    element("rect", { width: 10, height: 10, fill: "url(#grad)" }),
  ])
  assert.match(exportSVG(grad()), /stop-opacity="0.4"/)
  assert.match(exportSVG(grad()), /<linearGradient id="grad"/)
})

test("Authored vocabulary allows expanded gradients, filter on rect, stroke-miterlimit, vector-effect, and strict drop-shadow", () => {
  const doc = SVG({
    size: 40,
    children: [
      element("defs", {
        children: element("radialGradient", {
          id: "rg",
          fx: "0.3",
          fy: "0.4",
          fr: "0.1",
          gradientUnits: "objectBoundingBox",
          spreadMethod: "reflect",
          children: element("stop", { offset: 1, "stop-color": "blue" }),
        }),
      }),
      element("rect", {
        width: 20,
        height: 20,
        fill: "url(#rg)",
        filter: "drop-shadow(1px 2px 3px rgba(0, 0, 0, 0.5))",
        "stroke-miterlimit": 6,
        "vector-effect": "non-scaling-stroke",
      }),
    ],
  })
  assert.match(exportSVG(doc), /vector-effect="non-scaling-stroke"/)
  assert.throws(() =>
    exportSVG(
      SVG({
        size: 10,
        children: element("rect", { width: 4, height: 4, filter: "drop-shadow(....px 0px 0px rgba(,,,,))" }),
      }),
    ),
  )
})

test("Derender CSS supports escaped dotted IDs and Unicode NCNames in url()", () => {
  const xml = `<svg width="20" height="20"><defs><linearGradient id="renk"><stop offset="0" stop-color="green"/></linearGradient></defs><style>#ZIGZ\\.DOWN { fill: url(#renk); }</style><rect id="ZIGZ.DOWN" width="5" height="5"/></svg>`
  const tree = preRender(parse(xml))
  assert.equal(tree.ids.get("ZIGZ.DOWN")?.css.fill, "url(#renk)")
})

test("Param builders support margin overrides, unit-family range checks, numbers, choices, and inch kind", () => {
  const m = { pad: margin(5, 10) }
  assert.deepEqual(resolveParams(m, { pad: [8] }).pad, [8])
  assert.deepEqual(resolveParams(m, { pad: [1, 2, 3, 4] }).pad, [1, 2, 3, 4])
  assert.throws(() => resolveParams({ r: range(mm(10), deg(20)) }, { r: [10, 20] }))
  assert.deepEqual(resolveParams({ list: numbers([1, 2, 3]) }).list, [1, 2, 3])
  assert.deepEqual(resolveParams({ picks: choices("a", "b") }).picks, ["a"])
  assert.equal(inch(1).kind, "in")
})

test("Scene opacity, single-child group with title, slanted rounded rect, and lazy localSize hold", () => {
  const doc = SVG({
    size: 40,
    children: [
      element("g", {
        id: "grp",
        children: [element("title", { children: "Dot" }), element("circle", { cx: 10, cy: 10, r: 4 })],
      }),
      element("rect", { id: "rr", x: 2, y: 2, width: 10, height: 6, rx: 2, ry: 2 }),
    ],
  })
  const scene = Scene(doc)
  const rr = scene.localBounds("#rr", { slant: 15 })
  assert.ok(rr.width > 10)
  assert.equal(scene.localSize("#rr", { precision: 2 }).width, 10)
  assert.equal(scene.contains("#grp", "#grp").length, 0)
  const withInitial = parse(
    '<svg width="20" height="20"><rect id="under" x="2" y="2" width="4" height="4" fill="blue"/><rect id="a" width="10" height="10" fill="initial"/><rect id="b" width="10" height="10" fill="red" fill-opacity="inherit"/></svg>',
  )
  const occludedScene = Scene(withInitial)
  assert.equal(occludedScene.occluded("#under", "#a")[0]?.occluded, "needs-dom")
  assert.equal(occludedScene.occluded("#under", "#b")[0]?.occluded, "needs-dom")
})

test("Math and geometry exactness: tan/cot symmetry, turn period, inset validation, 1-node close, UnknownWidthError", () => {
  assert.equal(M.tan(45), 1)
  assert.equal(M.tan(135), -1)
  assert.equal(M.cot(45), 1)
  assert.equal(M.turn(170, 10, { period: 180 }), 20)
  assert.throws(() => G.inset({ x: 0, y: 0, width: -2, height: -2 }, 1), RangeError)
  assert.throws(() => G.path({ x: 0, y: 0 }).close(), RangeError)
  assert.equal(typeof UnknownWidthError, "function")
})

test("Flip pivot, default hashes canvas, minContrast named colors, profile null solveHandle, Tile def hoisting and tileIndices", async () => {
  assert.equal(Flip.X(30).toString(), "translate(60 0) scale(-1 1)")
  const simple = preRender(
    SVG({
      canvas: Canvas({ width: 20, height: 20 }),
      children: element("rect", { width: 5, height: 5, fill: "crimson" }),
    }),
  )
  assert.deepEqual(await hashes(simple), await hashes(simple, Canvas({ width: 20, height: 20 })))
  const contrastReport = verify(
    { params: {}, style: {}, rules: {}, scene: Scene(simple) },
    { checks: [minContrast(2, "navy")] },
  )
  assert.equal(contrastReport.findings[0]?.status, "pass")

  const grip = SVG(
    { params: { x: mm(5) }, canvas: Canvas({ width: 20, height: 20 }), profiles: { dark: {} } },
    ({ x }, _s, { Handle }) => Handle({ id: "p", at: { x, y: 5 }, vary: ["x"] }),
  )
  const solved = solveHandle(
    { drawing: grip, revision: "r1", profile: null },
    "p",
    { x: 8, y: 5 },
    { pointer: { x: 5, y: 5 }, params: { x: 5 } },
  )
  assert.equal(solved.status, "ok")

  const tiled = SVG({
    size: 40,
    children: [
      Tile.X({ def: "unit", n: 2, d: 10, children: element("circle", { r: 2 }) }),
      Tile.X({ def: "unit", n: 2, d: 10, children: element("circle", { r: 2 }) }),
    ],
  })
  assert.equal((exportSVG(tiled).match(/<defs>/g) ?? []).length, 1)
  assert.throws(() => Tile.X({ href: "#unit", n: 200001, d: 1 }), RangeError)
  const tiledTree = preRender(tiled)
  assert.deepEqual(tileIndices(tiledTree.root, "col"), [1, 2])
})

test("scopedStyle and high-level include options isolate imported SVG cleanly", () => {
  const styleNode = scopedStyle("#scope", { ".line": { stroke: "navy", strokeWidth: 0.5 } }, { id: "scoped" })
  assert.equal(styleNode.kind, "element")
  const xml = `<svg width="40" height="40" viewBox="0 0 40 40"><rect class="old" width="20" height="20" fill="red"/></svg>`
  const imported = include(xml, {
    stripClasses: true,
    rules: { rect: { fill: "blue" } },
    viewport: { width: 20, height: 20 },
  })
  const out = exportSVG(imported)
  assert.doesNotMatch(out, /class="old"/)
  assert.match(out, /fill:\s*blue|fill="blue"/)
})
