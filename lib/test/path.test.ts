import assert from "node:assert/strict";
import { test } from "node:test";
import { Canvas, SVG, element, inspectScene, renderSVG } from "moyo";

function path(d: string) {
  const tree = renderSVG(
    SVG({ canvas: Canvas({ width: 60, height: 60 }), children: element("path", { id: "shape", d }) }),
  );
  const [shape] = inspectScene(tree).select("#shape");
  assert.ok(shape);
  return { svg: tree.svg, box: shape.geometryBboxMm, fillable: shape.fillable };
}

test("Cubic and quadratic smooth paths use reflected controls and full precision for extrema", () => {
  assert.deepEqual(path("M0,0 C0,8 8,8 8,0 s8,-8 8,0").box, { x: 0, y: -6, w: 16, h: 12 });
  const quadratic = path("M0 0 q5 8 10 0 T20 0 z");
  assert.deepEqual(quadratic.box, { x: 0, y: -4, w: 20, h: 8 });
  assert.equal(quadratic.fillable, true);
  assert.match(path("M0 0 C1.11115 2 3 4 5 6").svg, /M 0 0 C 1.1112 2 3 4 5 6/);
  assert.equal(path("M0 0Q5 8.00001 10 0").box?.h, 4.000005);
});

test("A nearly quadratic cubic keeps its interior extremum in both directions", () => {
  for (const sign of [1, -1]) {
    const box = path(`M0 0 C1 ${sign} 2 ${sign} 3 ${sign}e-16`).box;
    assert.ok(box);
    assert.ok(Math.abs(box.h - 0.75) < 1e-14);
    assert.equal(box.y, sign < 0 ? -box.h : 0);
  }
});

test("Arcs retain case, separate adjacent flags, and bound only the directed sweep", () => {
  const arc = path("M0 0a10 5 0 0120 0");
  assert.match(arc.svg, /M 0 0 a 10 5 0 0 1 20 0/);
  assert.deepEqual(arc.box, { x: 0, y: -5, w: 20, h: 5 });
  assert.equal(path("M0 0A10 5 0 0 0 20 0").box?.h, 5);
  for (const d of ["M0 0 A1 1 0 2 0 1 1", "M0 0 A-1 1 0 0 0 1 1", "M0 0 C1 2 3", "M0 0z1", "M0 0 q1 2,,3 4"])
    assert.throws(() => path(d));
});
