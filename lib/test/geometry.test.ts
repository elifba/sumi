import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Canvas,
  Grid,
  Repeat,
  Ruler,
  SVG,
  Style,
  Tile,
  drawing,
  exportSVG,
  geometric,
  hashes,
  hatch,
  inset,
  inspectScene,
  param,
  pitch,
  preRender,
} from "moyo";
import { jsx } from "moyo/jsx-runtime";

const canvas = Canvas({ width: 90, height: 60 });
function close(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} differs from ${expected}`);
}

test("A grid fits whole major intervals and retains coincident minor ticks", () => {
  const scale = Ruler(93, 1, 10);
  assert.equal(scale.margin, 1.5);
  assert.equal(scale.length, 90);
  assert.equal(scale.minor.length, 91);
  assert.equal(scale.major.at(-1), 91.5);
  const grid = Grid(canvas.inner, 6, 5);
  assert.equal(grid.rows, 2);
  assert.equal(grid.row.height, 30);
  assert.deepEqual(grid.minor.horizontal[5], grid.major.horizontal[1]);
  assert.equal(grid.minor.vertical.length + grid.major.vertical.length, 20);
  assert.throws(() => Ruler(1, 0, 2));
  assert.throws(() => inset(canvas.trim, 30));
});

test("Rotating the hatch changes horizontal intercepts and preserves the normal distance", () => {
  const box = Grid(canvas.inner, 6, 5).row;
  for (const [slant, intercept] of [
    [55, 7.32464753257],
    [60, 6.92820323028],
    [58, 7.07507042017],
  ] as const) {
    const lines = hatch(box, 180 - slant, 6);
    assert.equal(lines.length, 15);
    const top = lines.map((line) => line.from).filter((p) => Math.abs(p.y) < 1e-8);
    assert.ok(top.length > 2);
    for (const [i, p] of top.entries()) {
      const next = top[i + 1];
      if (next) close(p.x - next.x, intercept);
    }
    for (const gap of pitch(lines)) close(gap, 6);
    for (const { from, to } of lines) {
      assert.ok(to.y > from.y);
      for (const { x, y } of [from, to]) assert.ok(x >= -1e-8 && x <= 90 + 1e-8 && y >= -1e-8 && y <= 30 + 1e-8);
    }
  }
  assert.equal(hatch(box, 0, 6).length, 4);
  assert.equal(hatch(box, 90, 6).length, 14);
  assert.equal(hatch(box, 0, 6, { x: 10, y: 15 }).length, 5);
  assert.throws(() => hatch(box, 0, 0));
  assert.throws(() => hatch(box, 0, 0.001), /limit/);
});

test("Clipped fragments on the same carrier count once in either direction", () => {
  const strokes = [
    { from: { x: 1, y: 0 }, to: { x: 4, y: 0 }, width: 0.4 },
    { from: { x: 30, y: 6 }, to: { x: 16, y: 6 }, width: 0.2 },
    { from: { x: 60, y: 6 }, to: { x: 28, y: 6 }, width: 0.6 },
  ];
  assert.deepEqual(pitch(strokes), [6]);
  assert.deepEqual(pitch(strokes, "ink"), [5.5]);
  assert.throws(() => pitch([...strokes, { from: { x: 0, y: 0 }, to: { x: 1, y: 1 } }]), /parallel/);
  assert.throws(() => pitch(strokes.slice(1)), /distinct/);
  assert.throws(() => pitch([{ from: { x: 1, y: 1 }, to: { x: 1, y: 1 } }]), /direction/);
});

test("Placement keys, coordinates and pitch use full precision in millimeters", () => {
  const sheet = Canvas({ width: 6, height: 4, unit: "cm", origin: "center" });
  const path = jsx("path", { d: "M0,0h2 m-2 .61234L2 .61234", stroke: "black", "stroke-width": 0.04 });
  const doc = SVG({
    canvas: sheet,
    children: [
      jsx("defs", { children: jsx("g", { id: "pair", children: path }) }),
      Tile({ href: "#pair", rows: 2, dy: 1, id: (row) => "row-" + row }),
    ],
  });
  const tree = preRender(doc, { precision: 1 });
  const scene = inspectScene(tree);
  assert.equal(scene.select("#row-*").length, 2);
  const key = "#row-2/#pair/path";
  const [instance] = scene.select(key);
  assert.equal(instance?.geometryBboxMm?.y, 30);
  assert.equal(instance?.geometryBboxMm?.x, 30);
  assert.equal(scene.pitch("#row-2").length, 1);
  for (const gap of scene.pitch(key)) close(gap, 6.1234);
  for (const gap of scene.pitch(key, "ink")) close(gap, 5.7234);
  assert.match(exportSVG(doc, { precision: 1 }), /d="M 0 0 h 2 m -2 0.6 L 2 0.6"/);
  assert.match(exportSVG(doc), /tile-row-1 tile-row-first tile-col-1 tile-col-first tile-col-last/);
  assert.throws(() => exportSVG(SVG({ canvas, children: jsx("path", { d: "M 1 2 L 0" }) })));
});

test("Repeat applies key scopes without wrappers or changes to the shared child", () => {
  const child = jsx("path", { id: "./rib", d: "M0 0L1 1" });
  const root = SVG({
    canvas,
    children: [
      Repeat({ n: 2, id: "row", keys: ["a", "b"], children: child }),
      jsx("g", { id: "gallery", children: Repeat({ n: 2, children: child }) }),
      Repeat({ n: 1, children: child }),
    ],
  });
  assert.deepEqual(
    [...preRender(root).ids.keys()],
    ["row-a_rib", "row-b_rib", "gallery", "gallery-0_rib", "gallery-1_rib", "rib-0"],
  );
  assert.equal(exportSVG(root).match(/<g /g)?.length, 1);
  assert.throws(() => Repeat({ n: 2, keys: ["a", "a"], children: child }));
});

test("Geometric widths propagate and reject CSS or Profile changes before export", async () => {
  const draw = drawing({
    params: { weight: param.mm(0.6, [0.1, 1]) },
    profiles: { red: { ".guide": { stroke: "red" } }, bad: { ".guide": { strokeWidth: 1 } } },
    render({ weight }) {
      return SVG({
        canvas,
        children: [
          jsx("defs", {
            children: jsx("g", {
              id: "rib",
              "stroke-width": geometric(weight, "weight"),
              children: jsx("rect", { id: "inner", class: "guide", width: 2, height: 2 }),
            }),
          }),
          jsx("use", { id: "copy", href: "#rib" }),
        ],
      });
    },
  });
  const a = preRender(draw.render());
  assert.equal(a.ids.get("copy")?.meta.strokeWidthParam, "weight");
  assert.equal(a.ids.get("inner")?.meta.strokeWidthLocked, true);
  const first = await hashes(a, canvas);
  const red = await hashes(preRender(draw.render({}, "red")), canvas);
  assert.equal(first.geometryHash, red.geometryHash);
  assert.notEqual(first.styleHash, red.styleHash);
  assert.throws(() => exportSVG(draw.render({}, "bad")), /geometric/);
  assert.throws(() => draw.render({ weight: 4 }));
  assert.throws(
    () =>
      exportSVG(
        SVG({
          canvas,
          children: [
            Style({ rules: { "#frame": { strokeWidth: 1 } } }),
            jsx("rect", { id: "frame", "stroke-width": geometric(0.6) }),
          ],
        }),
      ),
    /geometric/,
  );
});
