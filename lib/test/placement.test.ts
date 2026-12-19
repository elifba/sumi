import assert from "node:assert/strict";
import { test } from "node:test";
import { Canvas, SVG, Tile, def, element, hashes, inspectScene, renderSVG } from "moyo";
import { evaluate, include } from "moyo/derender";

const canvas = Canvas({ width: 210, height: 297 });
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
              children: Tile({ href: "#shape", rows: 8, cols: 7, dx: 29.734, dy: 30 }),
            }),
          ],
        }),
      ],
    }),
  );
}

test("A crop resolves as geometry with a stable hash across ID changes", async () => {
  const tree = placements("Crop");
  const original = await hashes(tree, canvas);
  const renamed = await hashes(placements("Print"), canvas);
  assert.deepEqual(original, renamed);
  assert.notEqual(original.geometryHash, (await hashes(placements("Crop", 181), canvas)).geometryHash);
  assert.match(tree.svg, /clip-path="url\(#Crop\)"/);
  assert.equal(tree.ids.get("Tile")?.children.length, 56);
  const scene = inspectScene(tree);
  const positions = scene.select("#shape");
  assert.equal(positions.length, 56);
  assert.equal(scene.select("#shape.outline").length, 56);
  assert.equal(positions[0]?.geometryBboxMm?.y, 33.5);
  assert.equal(positions[0]?.geometryBboxMm?.x, 15);
  assert.equal(positions.at(-1)?.geometryBboxMm?.y, 243.5);
  assert.equal(positions.at(-1)?.geometryBboxMm?.x, 193.404);
  assert.equal(scene.select("#Tile")[0]?.bboxKind.ink, "unknown");
  assert.throws(
    () => renderSVG(SVG({ canvas, children: [element("g", { id: "x" }), element("g", { "clip-path": "url(#x)" })] })),
    /clipPath/,
  );
  assert.throws(() => evaluate('<svg><g clip-path="url(https://example.test/)"/></svg>'));
});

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
    assert.throws(() => renderSVG(SVG({ canvas, children: element("g", { transform }) })));
    assert.throws(() => evaluate(`<svg><g transform="${transform}"/></svg>`));
  }
  const doc = evaluate('<svg><g transform="translate(0.55555 2) rotate(90)"/></svg>');
  assert.match(renderSVG(doc).svg, /translate\(0.5556 2\) rotate\(90\)/);
});

test("Viewports, ancestor transforms and use offsets compose before measuring curves", () => {
  const svg = evaluate(
    '<svg width="200mm" height="100mm" viewBox="0 0 50 50"><defs><path id="a" d="M0 0 Q5 8 10 0"/></defs><g transform="translate(5,2) rotate(90)"><use href="#a" x="3"/></g></svg>',
  );
  const scene = inspectScene(svg);
  assert.deepEqual(scene.select("#a")[0]?.geometryBboxMm, { x: 52, y: 10, w: 8, h: 20 });
  const doc = evaluate(
    '<svg width="100mm" height="50mm" viewBox="0 0 50 50" preserveAspectRatio="none"><path id="arc" d="M0 0A10 5 0 0 1 20 0"/></svg>',
  );
  assert.deepEqual(inspectScene(doc).select("#arc")[0]?.geometryBboxMm, { x: 0, y: -5, w: 40, h: 5 });
  const rotated = SVG({
    canvas,
    children: element("path", {
      id: "p",
      transform: "translate(1.123456 0) rotate(90) scale(2)",
      d: "M0 0L10 0M0 3L10 3",
    }),
  });
  const tree = renderSVG(rotated, { precision: 1 });
  assert.match(tree.svg, /translate\(1.1 0\)/);
  assert.deepEqual(inspectScene(tree).pitch("#p"), [6]);
  assert.equal(inspectScene(tree).select("#p")[0]?.geometryBboxMm?.x, 1.123456 - 6);
});
