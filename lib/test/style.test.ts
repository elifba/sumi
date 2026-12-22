import assert from "node:assert/strict"
import { test } from "node:test"
import {
  Canvas,
  SVG,
  Style,
  decodeRules,
  mergeRules,
  scopedCSS,
  validateProfile,
  Geo,
  element,
  drawing,
  hashes,
  renderSVG,
  type Rules,
} from "@roktas/sumi"
import { jsx } from "@roktas/sumi/jsx-runtime"

const canvas = Canvas({ width: 60, height: 60 })
function page(rules: Rules) {
  return renderSVG(
    SVG({
      canvas,
      children: [
        Style({ rules }),
        jsx("text", { id: "PLACEHOLDER-CODE", class: "code", children: "123" }),
        jsx("text", { id: "EMBED-CHARS", class: "code", children: "A" }),
      ],
    }),
  )
}

function labels(fontSize = 2.8, fill = "red", overflow: "visible" | "hidden" = "hidden") {
  return page({
    "#PLACEHOLDER-CODE": { fill },
    ".code": {
      fontFamily: "Operator Mono Lig",
      fontSize,
      fontWeight: 300,
      letterSpacing: "-0.01235pt",
      textAnchor: "end",
      overflow,
      fill: "black",
    },
    "#EMBED-CHARS": { fill: "blue" },
  })
}
test("Page labels share type metrics and override paint by ID", async () => {
  const first = labels()
  assert.match(first.svg, /font-family: "Operator Mono Lig";\n      font-size: 2\.8px;/)
  assert.match(first.svg, /letter-spacing: -0\.0124pt;/)
  assert.equal(first.ids.get("PLACEHOLDER-CODE")?.css.fill, "red")
  assert.equal(first.ids.get("EMBED-CHARS")?.css.fill, "blue")
  const original = await hashes(first, canvas)
  const larger = await hashes(labels(3), canvas)
  assert.notEqual(original.geometryHash, larger.geometryHash)
  assert.equal(original.styleHash, larger.styleHash)
  for (const tree of [labels(2.8, "green"), labels(2.8, "red", "visible")]) {
    const changed = await hashes(tree, canvas)
    assert.equal(original.geometryHash, changed.geometryHash)
    assert.notEqual(original.styleHash, changed.styleHash)
  }
})

test("Typed CSS validates layout separately from Profile paint", () => {
  const values = page({ text: { fontFamily: "monospace", fontSize: "0.00001px", letterSpacing: 2 } }).rules[0]
    ?.declarations
  assert.deepEqual(values, { "font-family": "monospace", "font-size": "0", "letter-spacing": "2px" })
  for (const block of [
    { fontSize: -1 },
    { fontSize: "-0px" },
    { fontSize: "2" },
    { letterSpacing: "1e2px" },
    { fontWeight: 0 },
    { fontFamily: "A; B" },
  ]) {
    assert.throws(() => page({ text: block }), /Invalid/)
  }
  const profiles = { bad: { text: { fill: "red", fontSize: 4 } } }
  assert.throws(() => drawing({ params: {}, profiles, render: () => SVG({ canvas }) }), /Profile/)
})

test("Imported rules validate values and retain inherited properties", () => {
  const base = decodeRules({ ".frame": { stroke: "#5B67AF", strokeWidth: 0.32 } })
  const merged = mergeRules(base, { ".frame": { strokeWidth: 0.16 } })
  assert.deepEqual(merged[".frame"], { stroke: "#5B67AF", strokeWidth: 0.16 })
  assert.equal(scopedCSS("#Draw", merged), "#Draw .frame { stroke: #5B67AF; stroke-width: 0.16; }")
  assert.throws(() => scopedCSS("#Draw, rect", merged))
  assert.equal(
    scopedCSS("#Layer", { ".a": { fill: "red" }, ".b": { fill: "red" } }),
    "#Layer .a, #Layer .b { fill: red; }",
  )
  assert.equal(base[".frame"]?.strokeWidth, 0.32)
  assert.throws(() => decodeRules({ ".bad": { strokeLinejoin: "bad" } }), /strokeLinejoin.*\.bad/)
  assert.throws(() => validateProfile({ ".bad": { strokeWidth: -4 } }), /strokeWidth.*\.bad/)
  assert.throws(() => validateProfile({ ".bad": { fontSize: 12 } }), /fontSize/)
  assert.throws(() => decodeRules({ "#Draw .plane": { fill: "red" } }), /selector/)
})

test("An affine fit is a finite SVG matrix", () => {
  const transform = Geo.fit({ x: 1, y: 2, width: 20, height: 30 }, { x: 0, y: 0, width: 40, height: 60 })
  const tree = renderSVG(
    SVG({ canvas, children: element("rect", { id: "fitted", x: 1, y: 2, width: 20, height: 30, transform }) }),
  )
  assert.equal(tree.ids.get("fitted")?.attrs.transform, "matrix(2 0 0 2 -2 -4)")
  assert.throws(() => element("rect", { transform: [1, 0, 0, NaN, 0, 0] }), /finite/)
  assert.throws(() => element("rect", { transform: [1, 0] }), /six/)
})
