import assert from "node:assert/strict";
import { test } from "node:test";
import { Canvas, SVG, axis, drawing, element, exportSVG, matrix, param } from "moyo";

const box = drawing({
  params: { width: param.mm(2, [1, 10]), height: param.mm(2), side: param.enum("left", ["left", "right"]) },
  profiles: { light: {}, dark: { "#box": { fill: "red" } } },
  render({ width, height }) {
    return SVG({ canvas: Canvas({ width: 20, height: 20 }), children: element("rect", { id: "box", width, height }) });
  },
});

test("Rules match the original row, see previous patches and preserve the original ID", () => {
  const product = matrix({
    drawing: box,
    axes: { width: axis([2, 4], { candidates: [2, 5] }), side: ["left"], profile: ["light", "dark"] },
    derive: ({ width }) => ({ double: width * 2 }),
    exclude: [({ width, profile }) => width === 4 && profile === "dark"],
    rules: (rule) => [
      rule("wider", {
        intent: "Add width.",
        when: { double: 4 },
        apply: ({ width }) => ({
          params: { width: width + 1 },
          style: { "#box": { stroke: "black", fill: "red" } },
        }),
      }),
      rule("taller", {
        intent: "Use the new width.",
        when: ({ width }) => width === 2,
        apply: ({ double }) => ({
          params: { height: double },
          style: { "#box": { fill: "blue" } },
        }),
      }),
    ],
  });
  const result = product.expand();
  const [first, second, third] = result.cells;
  assert.ok(first && second && third);
  assert.equal(result.cells.length, 3);
  assert.deepEqual(result.axes.width?.candidates, [5]);
  assert.deepEqual(result.axes.side?.candidates, ["right"]);
  assert.deepEqual(result.axes.double, { origin: "computed", values: [4, 8] });
  assert.equal(
    first.variantId,
    encodeURIComponent(JSON.stringify([null, ["width", 2], ["side", "left"], ["profile", "light"]])),
  );
  for (const entry of result.rules) assert.deepEqual(entry.targets, [first.variantId, second.variantId]);
  const effective = first.resolve();
  assert.deepEqual(effective, {
    params: { width: 3, height: 6, side: "left" },
    profile: "light",
    style: { "#box": { stroke: "black", fill: "blue" } },
  });
  assert.equal(first.row.width, 2);
  assert.equal(first.resolve({ params: { width: 5 } }).params.width, 5);
  assert.throws(() => second.resolve({ params: { width: 4 } }), /Excluded/);
  assert.equal(third.resolve().params.height, 2);
  assert.equal(first.resolve(undefined, { ...effective, params: { ...effective.params, width: 7 } }).params.width, 7);
  assert.match(exportSVG(first.render(effective)), /fill: blue/);
  assert.deepEqual(
    product.expand().cells.map((c) => c.resolve()),
    result.cells.map((c) => c.resolve()),
  );
});

test("Collections expand the drawing key first and assemblies hydrate shared Params", () => {
  const collection = matrix({
    drawings: { Front: box, Back: box },
    axes: { profile: ["light", "dark"] },
    variantId: ({ drawing: key, profile }) => key.toLowerCase() + "-" + profile,
  }).expand();
  assert.equal(collection.kind, "collection");
  assert.deepEqual(
    collection.cells.map((cell) => cell.variantId),
    ["front-light", "front-dark", "back-light", "back-dark"],
  );
  assert.deepEqual(collection.axes.drawing, { origin: "computed", values: ["Front", "Back"] });
  const parts = matrix({
    kind: "assembly",
    params: { width: param.mm(15) },
    derive: ({ part }) => ({ side: part.toUpperCase() }),
    drawings: {
      left: ({ width }) => box.render({ width: width / 3 }),
      right: ({ width }) => box.render({ width: width / 5 }),
    },
  }).expand();
  assert.deepEqual(
    parts.cells.map((cell) => cell.variantId),
    ["left", "right"],
  );
  assert.deepEqual(parts.axes.side?.values, ["LEFT", "RIGHT"]);
  const widths = parts.cells.map((cell) => exportSVG(cell.render(cell.resolve())));
  assert.match(widths[0] ?? "", /id="box" width="5"/);
  assert.match(widths[1] ?? "", /id="box" width="3"/);
});

test("Expansion rejects invalid products before render and enforces final exclusions", () => {
  const axes = { width: [2, 3, 4] };
  assert.throws(() => matrix({ drawing: box, axes }).expand(2), /limit/);
  assert.throws(() => matrix({ drawing: box, axes: { width: [] } }).expand(), /Empty/);
  assert.throws(() => matrix({ drawing: box, axes: { width: [0] } }).expand());
  assert.throws(() => matrix({ drawing: box, axes, exclude: () => true }).expand(), /excluded/);
  assert.throws(() => matrix({ drawing: box, axes, derive: () => ({ width: 0 }) }).expand(), /Conflicting/);
  for (const id of ["", "a#b", "a/b", "a b", "same"])
    assert.throws(() => matrix({ drawing: box, axes, variantId: () => id }).expand(), /variantId/);
  const [cell] = matrix({
    drawing: box,
    axes,
    rules: (rule) => [rule("bad", { intent: "Outside the range.", apply: () => ({ params: { width: 11 } }) })],
  }).expand().cells;
  assert.ok(cell);
  assert.throws(() => cell.resolve());
});
