import assert from "node:assert/strict";
import { test } from "node:test";
import { Canvas, SVG, element, inspectScene } from "moyo";

test("Alignment compares extreme centers inclusively and spacing sorts without changing document order", () => {
  const scene = inspectScene(
    SVG({
      canvas: Canvas({ width: 40, height: 20 }),
      children: [
        [30, 2],
        [4, 2.01],
        [10, 2.005],
      ].map(([cx, cy], index) => element("circle", { id: "dot-" + index, cx, cy, r: index + 1 })),
    }),
  );
  assert.deepEqual(scene.spacing("#dot-*", "x"), [6, 20]);
  assert.equal(scene.aligned("#dot-*", "y"), true);
  assert.equal(scene.aligned("#dot-*", "y", 0.009), false);
  assert.deepEqual(
    scene.select("#dot-*").map((node) => node.id),
    ["dot-0", "dot-1", "dot-2"],
  );
  assert.deepEqual(scene.spacing("#none", "x"), []);
  assert.deepEqual(scene.aligned("#none", "x"), []);
  assert.throws(() => scene.spacing("#dot-1", "y"), RangeError);
  assert.throws(() => scene.aligned("#dot-*", "y", -1), RangeError);
});

test("Signed clearance measures the correct sheet edge in millimeters and keeps missing evidence distinct", () => {
  const scene = inspectScene(
    SVG({
      canvas: Canvas({ width: 10, height: 6, unit: "cm", margin: 1, bleed: 0.5 }),
      children: [
        element("rect", {
          id: "mark",
          class: "item",
          x: -0.5,
          y: 2,
          width: 1,
          height: 1,
          stroke: "black",
          "stroke-width": 0.2,
        }),
        element("text", { class: "item", children: "Ink" }),
        element("g", { class: "item" }),
      ],
    }),
  );
  assert.deepEqual(scene.clearance("#mark"), [5]);
  assert.deepEqual(scene.clearance("#mark", "inner"), [-5]);
  assert.deepEqual(scene.clearance("#mark", "bleed", "ink"), [9]);
  assert.deepEqual(scene.clearance(".item", "trim", "ink"), [4, "needs-dom", null]);
  assert.equal(scene.spacing(".item", "x"), "needs-dom");
  assert.equal(scene.aligned(".item", "y"), "needs-dom");
});

test("Perpendicular ink gaps exclude the two half widths even when the boxes overlap", () => {
  const scene = inspectScene(
    SVG({
      canvas: Canvas({ width: 40, height: 40 }),
      children: [
        element("line", { class: "pair", x1: 10, y1: 10, x2: 26, y2: 22, stroke: "black", "stroke-width": 0.4 }),
        element("line", { class: "pair", x1: 6.4, y1: 14.8, x2: 22.4, y2: 26.8, stroke: "black", "stroke-width": 0.6 }),
      ],
    }),
  );
  const [pitch] = scene.pitch(".pair");
  const [gap] = scene.pitch(".pair", "ink");
  assert.ok(pitch !== undefined && Math.abs(pitch - 6) < 1e-12 && pitch >= 5.75);
  assert.ok(gap !== undefined && Math.abs(gap - 5.5) < 1e-12 && gap < 5.75);
});
