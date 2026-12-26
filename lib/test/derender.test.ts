import assert from "node:assert/strict"
import { test } from "node:test"
import { renderSVG, withStyles, canvasOf, exportSVG, preRender, SVG, Canvas, Scene, hashes } from "@elifba/sumi"
import { element } from "@elifba/sumi/core"
import {
  Imported,
  Raw,
  decompile,
  parse,
  extract,
  include,
  replaceChildren,
  preserve,
  sanitize,
} from "@elifba/sumi/derender"
import { sample, unsafe, roundtrip } from "./consumer/imports.ts"

test("The static SVG filter checks markup, expanded references and styles before output", () => {
  for (const body of [
    '<linearGradient x1="bogus"/>',
    '<radialGradient gradientUnits="bogus"/>',
    "<linearGradient><rect/></linearGradient>",
    "<style>rect { fill:<!-- split -->red }</style>",
    '<rect id="a"/><circle style="fill:url(#a)"/>',
    '<svg preserveAspectRatio="bogus"/>',
  ])
    assert.throws(() => parse("<svg>" + body + "</svg>"), body)
  for (const input of unsafe) assert.throws(() => parse(input), input)
  assert.throws(() => sanitize(element("svg", { children: element("script", {}) })))
  assert.throws(
    () => exportSVG(SVG({ canvas: Canvas({ width: 1, height: 1 }), children: element("g", { id: "a.b" }) })),
    /Invalid ID/,
  )
})

function gradientHashes(fill: string) {
  const tree = preRender(
    parse(
      '<svg width="20" height="20"><defs><linearGradient id="ink"><stop offset="0" stop-color="' +
        fill +
        '"/></linearGradient></defs><rect width="10" height="10" style="fill:url(#ink)"/></svg>',
    ),
  )
  return hashes(tree, canvasOf(tree.original))
}

test("A gradient selected through CSS changes only the Style digest", async () => {
  const red = await gradientHashes("red")
  const blue = await gradientHashes("blue")
  assert.equal(red.geometryHash, blue.geometryHash)
  assert.notEqual(red.styleHash, blue.styleHash)
})

test("A document can mention a doctype inside a comment", () => {
  assert.match(exportSVG(parse("<svg><!-- <!DOCTYPE svg> --></svg>")), /<!DOCTYPE svg>/)
  assert.match(exportSVG(parse("<svg><text><![CDATA[<!DOCTYPE svg>]]></text></svg>")), /<!DOCTYPE svg>/)
  assert.throws(() => parse('<?xml version="1.0"?>\n<!--first-->\n<!--second--> <!DOCTYPE svg><svg/>'), /DTD/)
  assert.throws(() => parse("<!-- DTD --><!DOCTYPE svg><svg/>"), /DTD/)
})

test("Scene snapshots retain imported CSS and empty path evidence", () => {
  const xml = '<svg width="100" height="100"><path id="empty" style="stroke-miterlimit:4;font-style:italic"/></svg>'
  const path = Scene(parse(xml))
    .snapshot()
    .nodes.find((node) => node.id === "empty")
  assert.deepEqual(path?.segments, [])
  assert.equal(path?.style["stroke-miterlimit"], "4")
  assert.equal(path?.style["font-style"], "italic")
})

test("Imported SVG preserves private strings, mixed text, declarations and the external cascade", () => {
  const drawing = parse(sample)
  const tree = preRender(drawing)
  assert.equal(canvasOf(tree.original).unit, "mm")
  assert.equal(tree.ids.get("ZIGZ.first")?.meta.origin, "derendered")
  assert.equal(tree.ids.get("ENTR")?.css.fill, "red")
  const svg = exportSVG(drawing)
  assert.match(svg, /^<\?xml version="1.0" encoding="UTF-8" standalone="no"\?>\n<!--source-->/)
  assert.match(svg, /A &amp; B <tspan> <!\[CDATA\[<&>\]\]> <\/tspan> C/)
  assert.match(svg, /_:width="21.010"\s+sodipodi:nodetypes="cc"/)
  assert.equal(roundtrip(svg), svg)
  assert.equal(canvasOf(preRender(parse('<svg width="180" height="90"/>')).original).unit, "px")
  assert.equal(Scene(tree).select("#ENTR").length, 7)
})

test("Definition bounds use local geometry, including curve extrema and transformed references", () => {
  const scene = Scene(
    parse(`<svg width="200mm" height="100mm" viewBox="0 0 20 10">
    <defs>
      <path id="curve" d="M0 0 Q0 10 10 0" stroke="red" stroke-width="8"/>
      <g transform="scale(4)" display="none">
        <g id="pair" transform="translate(2 1)"><use href="#curve"/><use href="#curve" x="10"/></g>
      </g>
      <line id="line" x1="10" y1="0" x2="0" y2="10"/>
      <g id="empty"/><text id="label">a</text>
    </defs>
    <use href="#pair" transform="scale(2)"/>
  </svg>`),
  )
  const before = scene.snapshot()
  assert.deepEqual(scene.localBounds("#pair"), { x: 2, y: 1, width: 20, height: 5 })
  const box = scene.localBounds("#pair", { slant: 45 })
  assert.ok(Math.abs(box.width - 20) < 1e-10)
  assert.equal(scene.localBounds("#pair", { slant: 45 }), box)
  assert.ok(scene.localBounds("#line", { slant: 45 }).width < 1e-10)
  assert.equal(scene.localBounds("#line").width, 10)
  for (const id of ["pair", "#missing", "#empty", "#label"]) assert.throws(() => scene.localBounds(id), RangeError)
  for (const slant of [-90, 90, NaN]) assert.throws(() => scene.localBounds("#pair", { slant }), RangeError)
  assert.deepEqual(scene.snapshot(), before)
})

test("A definition size rounds projected extents in source units before placement", () => {
  const scene = Scene(
    parse(`<svg width="200mm" height="100mm" viewBox="0 0 20 10">
    <defs>
      <rect id="unit" x="0.0004" width="1.2345" height="3.0002"/>
      <line id="diagonal" x1="10" y1="0" x2="0" y2="10"/>
    </defs>
    <use href="#unit" transform="scale(2)"/>
  </svg>`),
  )
  const box = scene.localBounds("#unit")
  assert.deepEqual(scene.localSize("#unit", { precision: 3 }), { width: 1.235, height: 3 })
  assert.deepEqual(scene.localSize("#unit"), { width: box.width, height: box.height })
  assert.equal(scene.localBounds("#unit"), box)
  assert.deepEqual(scene.localSize("#diagonal", { slant: 45, precision: 0 }), { width: 0, height: 10 })
  assert.throws(() => scene.localSize("#missing"), RangeError)
  for (const precision of [-1, 0.1, 101, NaN]) assert.throws(() => scene.localSize("#unit", { precision }), RangeError)
})

test("Descriptive RDF is inert and namespace-bound", () => {
  const data =
    '<svg xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><rdf:RDF><rdf:Description rdf:about="https://example.test/"><dc:title>Ink</dc:title></rdf:Description></rdf:RDF></metadata></svg>'
  assert.match(roundtrip(data), /<dc:title>Ink<\/dc:title>/)
  assert.throws(() => parse(data.replace("dc:title", "script")))
})

test("Extraction retains one shared shape, literal IDs and the target's own visibility", () => {
  const selected = extract(parse(sample), "#ZIGZ")
  const tree = preRender(selected)
  assert.equal(tree.ids.get("ZIGS")?.children.length, 2)
  assert.equal(Scene(tree).select("#ENTR").length, 4)
  assert.equal(tree.ids.get("ENTR")?.css.fill, "red")
  assert.equal(tree.ids.get("ZIGZ")?.attrs.transform, "translate(0 1)")
  assert.doesNotMatch(exportSVG(selected), /display:none/)
  assert.equal(preRender(include(sample, "#Draw")).ids.get("Draw")?.css.display, "none")
  assert.equal(preRender(include(sample, "#ZIGZ.first")).ids.size, 3)
  assert.throws(() => extract(parse(sample), "#missing"), /Unknown/)
  const piece = include(sample, "#ZIGZ")
  assert.throws(
    () => exportSVG(SVG({ canvas: Canvas({ width: 10, height: 10 }), children: [piece, piece] })),
    /Duplicate/,
  )
})

test("An inherited paint server retains its transitive dependencies and the source viewport", () => {
  const xml =
    '<svg width="40" height="30"><defs><linearGradient id="a"><stop offset="0" stop-color="red"/></linearGradient><linearGradient id="b" href="#a"/></defs><g fill="url(#b)" xmlns:_="urn:p"><rect id="x" _:width="1.0" width="1"/></g><circle id="other"/></svg>'
  const tree = preRender(include(xml, "#x"))
  assert.deepEqual([...tree.ids.keys()], ["a", "b", "x"])
  assert.equal(tree.ids.get("x")?.attrs.fill, "url(#b)")
  assert.equal(tree.ids.get("x")?.attrs["xmlns:_"], "urn:p")
  assert.equal(tree.root.attrs.width, "40")
  assert.equal(tree.root.attrs.height, "30")
})

test("TSX keeps reachable editor IDs and screens constructed nodes again", () => {
  const svg =
    '<svg><style>#g1 {fill:red;}</style><g id="g1" aria-labelledby="text2"><text id="text2">A</text><path id="path3" d="M1 1"/><path id="path4" d="M2 2"/><use href="#path4"/></g></svg>'
  const source = decompile(svg)
  for (const id of ["g1", "text2", "path4"]) assert.ok(source.includes('id={"' + id + '"}'))
  assert.doesNotMatch(source, /path3/)
  assert.match(decompile(svg, { keep: "ids" }), /path3/)
  assert.match(decompile(svg, { target: "#path3" }), /path3/)
  assert.throws(() => Imported({ children: Raw.svg({ onload: "alert(1)" }) }), /Event/)
  assert.throws(() => decompile("<svg><script/></svg>"))
})

test("Inkscape page metadata and typography survive static SVG import", () => {
  const input = `<svg xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
 xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape">
 <sodipodi:namedview pagecolor="#fff"><inkscape:page width="210" height="297"/></sodipodi:namedview>
 <style>.title {font-stretch:normal; font-style:normal; text-align:center}</style>
 <text class="title" style="line-height:1.3;-inkscape-font-specification:'Adobe Jenson Pro, Light'">Title</text>
 </svg>`
  const svg = roundtrip(input)
  assert.match(svg, /<inkscape:page/)
  assert.match(svg, /font-stretch:normal/)
  assert.equal(roundtrip(svg), svg)
  assert.throws(() => parse(input.replace("width=", 'href="outside.svg" width=')))
  assert.throws(() => parse(input.replace("font-style:normal", "font-style:url(outside)")))
  assert.throws(() => parse(input.replace("inkscape:page", "script")))
})

test("Included drawings can share source IDs without sharing selectors", () => {
  const xml = `<svg><style>#shape {fill:url(#ink)}</style><defs>
 <linearGradient id="ink"><stop offset="0" stop-color="red"/></linearGradient>
 <path id="shape" d="M0 0L1 1"/></defs>
 <use id="copy" aria-labelledby="shape" href="#shape"/></svg>`
  const left = include(xml, { prefix: "Left" })
  const right = include(xml, { prefix: "Right", target: "#copy" })
  const sheet = SVG({ size: 20, children: [left, right] })
  const tree = preRender(sheet)
  for (const side of ["Left", "Right"]) {
    assert.equal(tree.ids.get(side + "-copy")?.attrs.href, "#" + side + "-shape")
    assert.equal(tree.ids.get(side + "-copy")?.attrs["aria-labelledby"], side + "-shape")
    assert.equal(tree.ids.get(side + "-shape")?.css.fill, "url(#" + side + "-ink)")
  }
  assert.doesNotMatch(exportSVG(sheet), /<style/)
})

test("Typed profiles can override imported styles without changing the source", () => {
  const original = include('<svg><style>.ink {stroke:red}</style><path id="line" class="ink" d="M0 0L1 0"/></svg>')
  const styled = sanitize(withStyles(original, { paint: { ".ink": { stroke: "blue", strokeWidth: 2 } } }))
  assert.equal(preRender(styled).ids.get("line")?.css.stroke, "blue")
  assert.equal(preRender(original).ids.get("line")?.css.stroke, "red")
  assert.equal(roundtrip(exportSVG(styled)), exportSVG(styled))
})

test("Compound class selectors match a single ancestor and retain specificity", () => {
  const tree = preRender(
    parse(`<svg><style>
 .picture.label .text {fill:blue;word-spacing:-0.5px}
 .label .text {fill:red}
 </style>
 <g class="label picture"><text class="text" dominant-baseline="middle" id="a">A</text></g>
 <g class="picture"><g class="label"><text class="text" id="b">B</text></g></g></svg>`),
  )
  assert.equal(tree.ids.get("a")?.css.fill, "blue")
  assert.equal(tree.ids.get("b")?.css.fill, "red")
})

test("Scene documentation separates a placement from its shared definition", () => {
  const shape = element("g", {
    id: "shape",
    doc: "Shared",
    children: element("circle", { id: "dot", r: 2, doc: "Round" }),
  })
  const drawing = SVG({
    size: 40,
    doc: "Sheet",
    children: [
      element("defs", {
        doc: "Library",
        children: [shape, element("use", { id: "copy", href: "#shape", doc: "Copy" })],
      }),
      element("g", {
        doc: "Row",
        children: [
          element("use", { id: "left", href: "#copy", doc: "Left" }),
          element("use", { id: "right", href: "#shape", doc: "Right", x: 10 }),
        ],
      }),
    ],
  })
  const scene = Scene(drawing)
  const before = scene.snapshot()
  const labels = (key?: string) => scene.doc(key).map(({ text }) => text)
  assert.deepEqual(labels(), ["Sheet", "Library", "Shared", "Round", "Copy", "Row", "Left", "Right"])
  assert.deepEqual(labels("#dot"), ["Sheet", "Library", "Shared", "Round"])
  assert.deepEqual(labels("#left"), ["Sheet", "Row", "Left", "Library", "Copy", "Shared"])
  assert.deepEqual(labels("#left/#copy/#dot"), ["Sheet", "Row", "Left", "Library", "Copy", "Shared", "Round"])
  assert.deepEqual(labels("#right/#dot"), ["Sheet", "Row", "Right", "Library", "Shared", "Round"])
  assert.equal(scene.doc("#left/#copy/#dot").at(-1)?.via, "#left/#copy")
  assert.equal(scene.doc("#dot").at(-1)?.via, undefined)
  assert.throws(() => scene.doc("#absent"), RangeError)
  assert.deepEqual(scene.snapshot(), before)
  assert.doesNotMatch(exportSVG(drawing), /doc=|Shared|Round/)
  assert.throws(() => preRender(SVG({ size: 10, children: element("path", { doc: 4 }) })), /plain text/)
})

test("Derender keeps documentation inert, including the detached ancestors of dependencies", () => {
  const xml = `<svg xmlns:_="urn:test" width="60" height="60" _:doc="Sheet">
    <g _:doc="Shapes"><path id="curve" d="M0 0L1 1" _:doc="Keep &amp; reuse"/></g>
    <g _:doc="Outer"><g _:doc="Inner"><use id="copy" href="#curve" _:doc="@define pwidth Part width"/></g></g>
  </svg>`
  const input = parse(xml)
  const docs = Scene(input).doc("#copy")
  assert.deepEqual(
    docs.map(({ text }) => text),
    ["Sheet", "Outer", "Inner", "@define pwidth Part width", "Shapes", "Keep & reuse"],
  )
  assert.ok(docs.every(({ origin }) => origin === "derendered"))
  const part = extract(input, "#copy")
  const source = exportSVG(part)
  assert.match(source, /_:doc="Outer&#10;Inner&#10;@define pwidth Part width"/)
  const restored = Scene(parse(source)).doc("#copy")
  assert.deepEqual(
    restored.flatMap(({ text }) => text.split("\n")),
    docs.map(({ text }) => text),
  )
  assert.deepEqual(
    restored.flatMap(({ definitions }) => definitions),
    [{ name: "pwidth", text: "Part width" }],
  )
  assert.match(decompile(part), /_:doc=/)
  const nested = SVG({ size: 60, children: include(xml, { prefix: "new", target: "#copy" }) })
  assert.doesNotMatch(exportSVG(nested), /_:doc|Part width/)
  assert.equal(Scene(nested).doc("#new-copy").at(-1)?.origin, "derendered")
})

test("Accessible names can refer to the sheet or a containing group without duplicating the target", () => {
  const xml = `<svg id="sheet" aria-label="Page">
    <g id="chart"><title>Chart</title><path id="bar" aria-labelledby="sheet chart"/><path id="other"/></g>
  </svg>`
  const part = extract(parse(xml), "#bar")
  assert.deepEqual([...preRender(part).ids.keys()].toSorted(), ["bar", "chart", "sheet"])
  assert.match(exportSVG(part), /<title>Chart<\/title>/)
  assert.match(exportSVG(part), /aria-labelledby="sheet chart"/)
})

test("Extract bounds the size of inherited documentation across dependencies", () => {
  const ids = Array.from({ length: 65 }, (_, i) => "d" + i)
  const shapes = ids.map((id) => `<g id="${id}"/>`).join("")
  const uses = ids.map((id) => `<use href="#${id}"/>`).join("")
  const input = parse(
    `<svg xmlns:_="urn:test"><defs _:doc="${"a".repeat(65536)}">${shapes}</defs><g id="row">${uses}</g></svg>`,
  )
  assert.throws(() => extract(input, "#row"), /SVG work limit/)
})

test("A replacement sheet preserves a validated top-level group exactly", () => {
  const group = '<g id="Draw" _:doc="keep">\r\n<!--🌿--><g><path d="M.0,0 L 1.234567890 0"/></g>\r\n</g>'
  const source = '\uFEFF<svg xmlns:_="urn:a"><title>ç🌿</title>' + group + '<g id="old"/></svg>'
  const sheet = '<svg xmlns:_="urn:a"><g id="guides"/><g id="Draw" /></svg>'
  const result = preserve(source, sheet, "#Draw")
  assert.equal(result, '<svg xmlns:_="urn:a"><g id="guides"/>' + group + "</svg>")
  assert.equal(preserve(result, sheet, "#Draw"), result)
  assert.throws(() => preserve(source, sheet.replace("urn:a", "urn:b"), "#Draw"))
  assert.throws(() => preserve(source, sheet, "#old"))
  assert.throws(() => preserve(source.replace("<!--🌿-->", '<use href="#old"/>'), sheet, "#Draw"))
  assert.throws(() => preserve(source.replace("<!--🌿-->", '<g id="guides"/>'), sheet, "#Draw"))
  assert.throws(() => preserve(source.replace("<!--🌿-->", "<script/>"), sheet, "#Draw"))
})

test("Local extraction keeps group styles, references and guidance without sheet paint", () => {
  const xml =
    '<svg xmlns:_="urn:a"><style>.line { stroke: red }</style><defs><path id="p" d="M0 0L1 1"/></defs><g _:doc="parent" fill="blue"><g id="a"><style>.line { opacity: 0.5 }</style><use id="b" class="line" href="#p"/></g></g></svg>'
  const normal = preRender(include(xml, "#a"))
  assert.match(normal.ids.get("b")?.attrs.style ?? "", /stroke:red/)
  const tree = preRender(include(xml, { target: "#a", styles: "local", prefix: "left" }))
  assert.equal(tree.ids.get("left-b")?.attrs.style, "opacity:0.5")
  assert.equal(tree.ids.get("left-b")?.attrs.href, "#left-p")
  assert.equal(tree.ids.get("left-a")?.attrs.fill, undefined)
  assert.equal(tree.ids.get("left-a")?.attrs["_:doc"], "parent")
  assert.throws(() =>
    include(xml.replace("stroke: red", "stroke: url(https://example.org)"), { target: "#a", styles: "local" }),
  )
})

test("Selected motifs retain ancestors, shared dependencies and source evidence", () => {
  const xml = `<svg xmlns:_="urn:test" width="40" height="40">
 <defs><rect id="unit" width="4" height="2"/></defs>
 <g id="Draw" _:doc="Sheet"><g transform="translate(2 3)"><use id="left" href="#unit"/><use id="right" x="5" href="#unit"/></g>
 <path id="unused" d="M0 0 L1 1"/></g></svg>`
  const group = include(xml, { target: "#Draw", keep: ["#left", "#right"], resource: "sheet.svg" })
  const svg = exportSVG(group)
  assert.doesNotMatch(svg, /unused|sheet\.svg/)
  assert.equal(svg.match(/id="unit"/g)?.length, 1)
  assert.equal(Scene(group).doc("#left")[0]?.resource, "sheet.svg")
  assert.match(svg, /translate/)
  const authored = renderSVG(SVG({ size: 40, children: group.children }))
  assert.doesNotMatch(authored.svg, /Sheet/)
  const embedded = include(authored, { prefix: "Fig" })
  const doc = Scene(embedded)
    .doc("#Fig-left")
    .find((d) => d.text === "Sheet")
  assert.equal(doc?.resource, "sheet.svg")
  assert.equal(doc?.origin, "derendered")
  assert.throws(() => include(xml, { target: "#Draw", keep: ["#unit"] }), /outside/)
  assert.throws(() => include(xml, { target: "#Draw", keep: ["#missing"] }), /Unknown/)
  const host = include('<svg width="40" height="40"><g id="slot"/></svg>')
  assert.throws(() => replaceChildren(host, "#oops", group.children), /destination/)
  assert.match(
    exportSVG(replaceChildren(host, "#slot", include('<svg width="4" height="4"><circle r="4"/></svg>').children)),
    /<circle/,
  )
})

test("Sanitize enforces stylesheet target types, namespace prefixes, and comment/style size limits", () => {
  assert.throws(
    () =>
      include(
        '<svg xmlns="http://www.w3.org/2000/svg"><style>.unused { mask: url(#r); }</style><rect id="r" width="2" height="2"/></svg>',
      ),
    /mask/,
  )
  assert.match(
    exportSVG(include('<svg xmlns="http://www.w3.org/2000/svg" xmlns:a.b="urn:test"/>')),
    /xmlns:a\.b="urn:test"/,
  )
  assert.throws(() => include(`<!--${"x".repeat(4_194_305)}--><svg xmlns="http://www.w3.org/2000/svg"/>`), /limit/)
  assert.throws(
    () => include(`<svg xmlns="http://www.w3.org/2000/svg"><style>${"a{}".repeat(1_500_000)}</style></svg>`),
    /limit/,
  )
  const doc = include(
    '<svg xmlns="http://www.w3.org/2000/svg" id="root" clip-path="url(#c)" aria-labelledby="t"><title id="t">Root</title><defs><clipPath id="c"><rect width="1" height="1"/></clipPath></defs><g id="pick" aria-labelledby="root"><rect width="2" height="2"/></g></svg>',
  )
  const out = exportSVG(extract(doc, "#pick"))
  assert.match(out, /<title id="t">Root<\/title>/)
  assert.doesNotMatch(out, /clip-path=/)
  const unref = include(
    '<svg xmlns="http://www.w3.org/2000/svg" id="root" clip-path="url(#c)" aria-labelledby="unused"><title id="unused">Unused</title><defs><clipPath id="c"><rect width="1" height="1"/></clipPath></defs><g id="plain"><rect width="2" height="2"/></g></svg>',
  )
  const plainOut = exportSVG(extract(unref, "#plain"))
  assert.doesNotMatch(plainOut, /clip-path=/)
  assert.doesNotMatch(plainOut, /aria-labelledby=/)
})
