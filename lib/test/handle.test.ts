import assert from "node:assert/strict";
import { test } from "node:test";
import { Canvas, Repeat, SVG, drawing, element, exportSVG, hashes, inspectScene, param, preRender } from "moyo";

const sheet = Canvas({ width: 10, height: 6, unit: "cm", origin: "paper" });
const origin = { x: 0, y: 0 };

test("Handle positions and guides inherit scope and transforms without changing production output", async () => {
  const box = drawing({
    params: { x: param.mm(2), visible: param.bool(true) },
    render({ x, visible }, { Handle }) {
      const at = { x, y: 1 };
      const grip = Handle({ id: "./tip", at, vary: ["x"], label: "Tip", guide: { from: origin, to: at } });
      at.x = 100;
      return SVG({
        canvas: sheet,
        children: element("g", {
          id: "frame",
          transform: "translate(5 1)",
          children: element("g", {
            id: "./inner",
            transform: "rotate(90)",
            children: [
              visible && Repeat({ id: "./row", n: 2, children: grip }),
              visible && Handle({ id: "../base", at: origin, vary: ["x"] }),
              element("circle", { cx: x, cy: 1, r: 1 }),
            ],
          }),
        }),
      });
    },
  });
  const a = box.render(),
    b = box.render({ visible: false });
  assert.equal(exportSVG(a), exportSVG(b));
  assert.deepEqual(await hashes(preRender(a), sheet), await hashes(preRender(b), sheet));
  const scene = inspectScene(a);
  assert.deepEqual(scene.snapshot(), inspectScene(b).snapshot());
  assert.deepEqual(scene.handles, [
    ...[0, 1].map((i) => ({
      id: "frame_inner_row-" + i + "_tip",
      label: "Tip",
      pos: { x: 40, y: 30 },
      guide: { fromMm: { x: 50, y: 10 }, toMm: { x: 40, y: 30 } },
    })),
    { id: "frame_base", pos: { x: 50, y: 10 } },
  ]);
});

test("Handle IDs are unique after scope resolution and vary accepts distinct numeric keys only", () => {
  const source = drawing({
    params: { width: param.mm(1), flag: param.bool(true) },
    render({ flag }, { Handle }) {
      if (!flag) {
        // @ts-expect-error A boolean has no numeric drag axis.
        return Handle({ id: "switch", at: origin, vary: ["flag"] });
      }
      const grip = Handle({ id: "./grip", at: origin, vary: ["width"] });
      return SVG({ canvas: sheet, children: [grip, grip] });
    },
  });
  assert.throws(() => exportSVG(source.render()), /Duplicate Handle ID grip/);
  assert.throws(() => source.render({ flag: false }), /numeric Params/);
});
