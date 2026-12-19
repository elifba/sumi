import assert from "node:assert/strict";
import { test } from "node:test";
import { canvasOf, exportSVG, preRender, element, SVG, Canvas, inspectScene } from "moyo";
import { evaluate, sanitize } from "moyo/derender";
import { sample, unsafe, roundtrip } from "./consumer/imports.ts";

test("The static SVG filter checks markup, expanded references and styles before output", () => {
  for (const input of unsafe) assert.throws(() => evaluate(input), input);
  assert.throws(() => sanitize(element("svg", { children: element("script", {}) })));
  assert.throws(
    () => exportSVG(SVG({ canvas: Canvas({ width: 1, height: 1 }), children: element("g", { id: "a.b" }) })),
    /Invalid ID/,
  );
});

test("Imported SVG preserves private strings, mixed text, declarations and the external cascade", () => {
  const drawing = evaluate(sample);
  const tree = preRender(drawing);
  assert.equal(canvasOf(tree.original).unit, "mm");
  assert.equal(tree.ids.get("ZIGZ.first")?.meta.origin, "derendered");
  assert.equal(tree.ids.get("ENTR")?.css.fill, "red");
  const svg = exportSVG(drawing);
  assert.match(svg, /^<\?xml version="1.0" encoding="UTF-8" standalone="no"\?>\n<!--source-->/);
  assert.match(svg, /A &amp; B <tspan> <!\[CDATA\[<&>\]\]> <\/tspan> C/);
  assert.match(svg, /_:width="21.010"\s+sodipodi:nodetypes="cc"/);
  assert.equal(roundtrip(svg), svg);
  assert.equal(canvasOf(preRender(evaluate('<svg width="180" height="90"/>')).original).unit, "px");
  assert.equal(inspectScene(tree).select("#ENTR").length, 7);
});

test("Descriptive RDF is inert and namespace-bound", () => {
  const data =
    '<svg xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><rdf:RDF><rdf:Description rdf:about="https://example.test/"><dc:title>Ink</dc:title></rdf:Description></rdf:RDF></metadata></svg>';
  assert.match(roundtrip(data), /<dc:title>Ink<\/dc:title>/);
  assert.throws(() => evaluate(data.replace("dc:title", "script")));
});
