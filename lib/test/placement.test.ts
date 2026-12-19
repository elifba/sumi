import assert from "node:assert/strict";
import { test } from "node:test";
import { Canvas, SVG, Tile, element, hashes, renderSVG } from "moyo";
import { evaluate } from "moyo/derender";

const canvas = Canvas({ width: 210, height: 297 });
function placements(id: string, width = 180) {
  return renderSVG(
    SVG({
      canvas,
      children: [
        element("defs", {
          children: [
            element("clipPath", { id, children: element("rect", { width, height: 240 }) }),
            element("rect", { id: "shape", width: 29.734, height: 30 }),
          ],
        }),
        element("g", {
          id: "Main",
          transform: "translate(15 28.5) translate(0 5)",
          children: element("g", {
            id: "Tile",
            "clip-path": "url(#" + id + ")",
            children: Tile({ href: "#shape", rows: 8, cols: 7, dx: 29.734, dy: 30 }),
          }),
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
