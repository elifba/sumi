import assert from "node:assert/strict"
import { test } from "node:test"
import { Canvas, Layer, Repeat, SVG, exportSVG, hashes, Scene, preRender, type Extension } from "@elifba/sumi"
import { element, revise } from "@elifba/sumi/core"
import { parse } from "@elifba/sumi/derender"
import { inkscape, rdf } from "@elifba/sumi/extension"
import { exportProof } from "@elifba/sumi/export"

const canvas = Canvas({ width: 10, height: 10 })
const layer = Layer({
  id: "guides",
  name: "A & B",
  locked: true,
  children: element("path", { id: "./bar", d: "M0 0 L1 2" }),
})
const plain = SVG({ canvas, children: layer })

test("Dialects apply to one document and descriptive markup stays out of both hashes", async () => {
  const extensions = [
    inkscape(),
    rdf({
      title: "Ink & paper",
      creator: "M",
      language: "en",
      format: "image/svg+xml",
      type: "http://purl.org/dc/dcmitype/StillImage",
    }),
  ]
  const result = exportSVG(plain, { extensions })
  const reopened = exportSVG(parse(result))
  assert.match(reopened, /<rdf:Description rdf:about="">/)
  assert.match(reopened, /<dc:language>en<\/dc:language>/)
  assert.match(reopened, /<dc:type rdf:resource="http:\/\/purl.org\/dc\/dcmitype\/StillImage"\/>/)
  assert.match(result, /xmlns:inkscape=/)
  assert.match(result, /xmlns:sodipodi=/)
  assert.match(result, /<dc:title>Ink &amp; paper<\/dc:title>/)
  assert.match(
    result,
    /<g id="guides" inkscape:groupmode="layer" inkscape:label="A &amp; B" sodipodi:insensitive="true">/,
  )
  const attached = SVG({ canvas, extensions, children: layer })
  assert.equal(exportSVG(attached), result)
  assert.equal(Scene(attached).select("#guides_bar").length, 1)
  assert.deepEqual(await hashes(preRender(attached), canvas), await hashes(preRender(plain), canvas))
  assert.match(exportSVG(plain), /<g id="guides">/)
  assert.throws(
    () => exportSVG(SVG({ canvas, children: element("g", { "inkscape:label": "No" }) })),
    /Unknown attribute/,
  )
  assert.throws(() => exportSVG(SVG({ canvas, "xmlns:inkscape": "wrong", extensions })), /Conflicting/)
})

test("A typed RDF work retains its class and Dublin Core resource on import", () => {
  const work = rdf({ node: "cc:Work", type: "http://purl.org/dc/dcmitype/StillImage", title: "Arches" })
  const svg = exportSVG(parse(exportSVG(plain, { extensions: [work] })))
  assert.ok(svg.includes('xmlns:cc="http://creativecommons.org/ns#"'))
  assert.match(svg, /<cc:Work rdf:about="">\s*<dc:title>Arches<\/dc:title>/)
  assert.ok(svg.includes('<dc:type rdf:resource="http://purl.org/dc/dcmitype/StillImage"/>'))
})

test("Successive transforms see resolved occurrences and preserve Repeat boundaries", () => {
  const calls: string[] = []
  const pass: Extension = {
    name: "repeat",
    transform({ root }) {
      calls.push("repeat")
      return revise(root.original, {
        children: Repeat({ id: "row", start: 1, n: 2, children: Layer({ id: "./grid" }) }),
      })
    },
    validate({ ids }) {
      calls.push(...ids.keys())
    },
    lint: () => ["empty layer"],
  }
  const doc = SVG({ canvas, extensions: [pass, inkscape()] })
  const result = preRender(doc)
  assert.deepEqual(calls, ["repeat", "row-1_grid", "row-2_grid"])
  assert.deepEqual(result.warnings, ["Empty Layer at #row-1_grid.", "Empty Layer at #row-2_grid.", "empty layer"])
  assert.equal(result.ids.get("row-2_grid")?.attrs["inkscape:groupmode"], "layer")
})

test("A Proof retains render-time Dialects and registers its custom Canvas", () => {
  const root = SVG({ size: [100, 60], viewBox: [10, 20, 1000, 600], children: layer })
  const review = preRender(root, { extensions: [inkscape()] })
  const proof = exportProof(review, Scene(review).canvas, [], "M1 0123456789abcdef")
  assert.ok(proof)
  assert.match(proof.svg, /inkscape:groupmode="layer"/)
  assert.equal(exportSVG(proof.document), proof.svg)
  assert.deepEqual(Scene(proof.document).canvas.localToMm, proof.localToMm)
})

test("Transforms cannot introduce broken references or duplicate IDs", () => {
  for (const children of [[layer, layer], [element("use", { href: "#missing" })]]) {
    const doc = SVG({
      canvas,
      extensions: [{ name: "broken", transform: ({ root }) => revise(root.original, { children }) }],
    })
    for (const action of [() => exportSVG(doc), () => Scene(doc)]) assert.throws(action, /Duplicate|Unresolved/)
  }
})

test("Layer attributes are visible to transforms without changing authored nodes", () => {
  const dialect = inkscape()
  const pass: Extension = {
    name: "observe",
    transform({ root, ids }) {
      assert.equal(ids.get("guides")?.attrs["inkscape:label"], "A & B")
      assert.equal(ids.get("guides")?.original.attrs["inkscape:label"], undefined)
      return root.original
    },
  }
  assert.equal(exportSVG(plain, { extensions: [dialect, pass] }), exportSVG(plain, { extensions: [dialect] }))
  const invalid = { ...dialect, layer: () => ({ "not:declared": "invalid" }) }
  assert.throws(() => preRender(plain, { extensions: [invalid] }), /Invalid dialect attribute/)
})
