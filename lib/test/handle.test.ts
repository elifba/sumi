import assert from "node:assert/strict"
import { test } from "node:test"
import {
  Canvas,
  Repeat,
  SVG,
  drawing,
  element,
  exportSVG,
  hashes,
  Scene,
  matrix,
  param,
  preRender,
  solveHandle,
} from "@roktas/sumi"

const sheet = Canvas({ width: 10, height: 6, unit: "cm", origin: "paper" })
const origin = { x: 0, y: 0 }

test("Handle positions and guides inherit scope and transforms without changing production output", async () => {
  const box = drawing({
    params: { x: param.mm(2), visible: param.bool(true) },
    render({ x, visible }, { Handle }) {
      const at = { x, y: 1 }
      const grip = Handle({ id: "./tip", at, vary: ["x"], label: "Tip", guide: { from: origin, to: at } })
      at.x = 100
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
      })
    },
  })
  const a = box(),
    b = box({ visible: false })
  assert.equal(exportSVG(a), exportSVG(b))
  assert.deepEqual(await hashes(preRender(a), sheet), await hashes(preRender(b), sheet))
  const scene = Scene(a)
  assert.deepEqual(scene.snapshot(), Scene(b).snapshot())
  assert.deepEqual(scene.handles, [
    ...[0, 1].map((i) => ({
      id: "frame_inner_row-" + i + "_tip",
      label: "Tip",
      pointMm: { x: 40, y: 30 },
      guide: { fromMm: { x: 50, y: 10 }, toMm: { x: 40, y: 30 } },
    })),
    { id: "frame_base", pointMm: { x: 50, y: 10 } },
  ])
})

test("Handle IDs are unique after scope resolution and vary accepts distinct numeric keys only", () => {
  const source = drawing({
    params: { width: param.mm(1), flag: param.bool(true) },
    render({ flag }, { Handle }) {
      if (!flag) {
        // @ts-expect-error A boolean has no numeric drag axis.
        return Handle({ id: "switch", at: origin, vary: ["flag"] })
      }
      const grip = Handle({ id: "./grip", at: origin, vary: ["width"] })
      return SVG({ canvas: sheet, children: [grip, grip] })
    },
  })
  assert.throws(() => exportSVG(source()), /Duplicate Handle ID grip/)
  assert.throws(() => source({ flag: false }), /numeric Params/)
})

test("A custom solver sees a frozen local start and clamps only the returned patch", () => {
  const box = drawing({
    params: { x: param.mm(2, [1, 5], 0.25), n: param.int(1, [1, 10]), flag: param.bool(false) },
    render({ x }, { Handle }) {
      return SVG({
        canvas: sheet,
        children: element("g", {
          id: "row",
          transform: "translate(" + x + " 0) rotate(90) scale(2)",
          children: Handle({
            id: "./grip",
            at: { x: 1, y: 0 },
            solve({ ptr, start, delta }) {
              if (![ptr, start, start.ptr, start.params, delta].every(Object.isFrozen)) throw Error("Mutable drag")
              if (start.ptr.x !== 1 || start.ptr.y !== 0 || ptr.y !== 0) throw Error("Wrong local pointer")
              return { x: start.params.x + delta.x, n: 1 + delta.x * 2, flag: delta.x > 0 }
            },
          }),
        }),
      })
    },
  })
  const start = { ptrMm: { x: 20, y: 20 }, params: { x: 2, n: 1, flag: false } }
  const target = { drawing: box, revision: "r1" }
  const first = solveHandle(target, "row_grip", { x: 20, y: 37 }, start)
  assert.deepEqual(first, { revision: "r1", status: "ok", params: { x: 2.75, n: 3, flag: true } })
  const next = solveHandle({ ...target, params: first.params }, "row_grip", { x: 20, y: 140 }, start)
  assert.deepEqual(next.params, { x: 5, n: 10, flag: true })
  assert.equal(start.params.x, 2)
  assert.throws(() => box({ x: 6 }))
  assert.throws(() => param.int(2, [1, 3], 0.5))
  assert.throws(() => param.mm(2, [1, 3], 0))
})

test("Vary fits two coupled axes continuously before rounding and preserves the grab offset", () => {
  const grid = drawing({
    params: { cols: param.int(2, [1, 10]), pitch: param.mm(2, [1, 5], 0.25) },
    render({ cols, pitch }, { Handle }) {
      return SVG({
        canvas: sheet,
        children: Handle({ id: "corner", at: { x: cols * pitch, y: cols + pitch }, vary: ["cols", "pitch"] }),
      })
    },
  })
  // The sum and product are symmetric. The preceding preview selects the branch with more columns.
  const target = { drawing: grid, revision: "r2", params: { cols: 3, pitch: 2 } }
  const start = { ptrMm: { x: 41, y: 42 }, params: { cols: 2, pitch: 2 } }
  const result = solveHandle(target, "corner", { x: 1 + 10 * 3.7 * 1.6, y: 2 + 10 * 5.3 }, start)
  assert.equal(result.status, "ok")
  assert.deepEqual(result.params, { cols: 4, pitch: 1.5 })
  const opposite = solveHandle(
    { ...target, params: { cols: 2, pitch: 3 } },
    "corner",
    { x: 1 + 10 * 3.7 * 1.6, y: 2 + 10 * 5.3 },
    start,
  )
  assert.deepEqual(opposite.params, { cols: 2, pitch: 3.75 })
})

test("Vary follows a curved path and includes moving ancestor transforms", () => {
  const source = drawing({
    params: { t: param.num(1, [0, 4]) },
    render({ t }, { Handle }) {
      return SVG({
        canvas: sheet,
        children: element("g", {
          transform: "translate(" + t + " 0)",
          children: Handle({ id: "trace", at: { x: 0, y: t * t }, vary: ["t"] }),
        }),
      })
    },
  })
  const target = { drawing: source, revision: "a" }
  const start = { ptrMm: { x: 10, y: 10 }, params: { t: 1 } }
  const result = solveHandle(target, "trace", { x: 30, y: 90 }, start)
  assert.equal(result.status, "ok")
  assert.ok(Math.abs(result.params.t - 3) < 1e-8)
  assert.equal(solveHandle(target, "trace", { x: 50, y: 250 }, start).params.t, 4)
})

test("An invalid drag keeps the last preview or cancels a missing Handle", () => {
  const source = drawing({
    params: { x: param.mm(2) },
    render({ x }, { Handle }) {
      return SVG({
        canvas: sheet,
        children: [
          Handle({ id: "bad", at: origin, solve: () => ({ x: NaN }) }),
          Handle({ id: "extra", at: origin, solve: () => ({ x: 2, other: 7 }) }),
          Handle({ id: "fixed", at: origin, vary: ["x"] }),
          element("g", { transform: "scale(0)", children: Handle({ id: "singular", at: { x, y: 1 }, vary: ["x"] }) }),
        ],
      })
    },
  })
  const target = { drawing: source, revision: "r3", params: { x: 3 } }
  const start = { ptrMm: origin, params: { x: 2 } }
  for (const id of ["bad", "extra", "fixed", "singular", "absent"]) {
    const result = solveHandle(target, id, { x: 50, y: 10 }, start)
    assert.deepEqual(result, { revision: "r3", status: id === "absent" ? "cancelled" : "unchanged", params: { x: 3 } })
  }
})

test("Matrix gestures keep the selected cell and enforce exclusions", () => {
  let visits = 0
  const cards = matrix({
    params: { x: param.mm(1, [1, 8]) },
    axes: { x: [1, 3] },
    variantId: ({ x }) => {
      visits++
      return "card" + x
    },
    exclude: ({ x }) => x > 5,
    render({ x }, { Handle }) {
      return SVG({ canvas: sheet, children: Handle({ id: "edge", at: { x, y: 0 }, vary: ["x"] }) })
    },
  })
  const target = { matrix: cards, variantId: "card3", revision: "r4" }
  const start = { ptrMm: { x: 30, y: 0 }, params: { x: 3 } }
  const preview = solveHandle(target, "edge", { x: 40, y: 0 }, start)
  assert.equal(preview.status, "ok")
  assert.ok(typeof preview.params.x === "number" && Math.abs(preview.params.x - 4) < 1e-8)
  const invalid = solveHandle({ ...target, params: preview.params }, "edge", { x: 70, y: 0 }, start)
  assert.equal(invalid.status, "unchanged")
  assert.deepEqual(invalid.params, preview.params)
  assert.equal(visits, 2)
  assert.equal(solveHandle({ ...target, revision: "r5" }, "edge", { x: 40, y: 0 }, start).status, "ok")
  assert.equal(visits, 4)
  assert.equal(solveHandle({ ...target, variantId: "missing" }, "edge", origin, start).status, "cancelled")
})

test("A varying integer can also count Repeat children during a drag", () => {
  const row = drawing({
    params: { count: param.int(2, [0.5, 6.5]) },
    render({ count }, { Handle }) {
      return SVG({
        size: 20,
        children: [
          Repeat({ n: count, children: element("circle", { r: 1 }) }),
          Handle({ id: "count", at: { x: count, y: 0 }, vary: ["count"] }),
        ],
      })
    },
  })
  for (const [x, expected] of [
    [4.7, 5],
    [0, 1],
    [10, 6],
  ] as const) {
    const result = solveHandle(
      { drawing: row, revision: "r1" },
      "count",
      { x, y: 0 },
      { ptrMm: { x: 2, y: 0 }, params: { count: 2 } },
    )
    assert.equal(result.params.count, expected)
  }
})

test("Integer and decimal half-steps round up after convergence", () => {
  const ticks = drawing({
    params: { x: param.int(2, [1, 7]), y: param.mm(0.1, [0.1, 0.3], 0.1) },
    render({ x, y }, { Handle }) {
      return SVG({ canvas: sheet, children: Handle({ id: "tick", at: { x, y }, vary: ["x", "y"] }) })
    },
  })
  const drag = (x: number, y: number) =>
    solveHandle(
      { drawing: ticks, revision: "tick" },
      "tick",
      { x, y },
      { ptrMm: { x: 20, y: 1 }, params: { x: 2, y: 0.1 } },
    ).params
  assert.deepEqual(drag(25, 1.5), { x: 3, y: 0.2 })
  assert.deepEqual(drag(65, 2.5), { x: 7, y: 0.3 })
  assert.deepEqual(drag(24.99999, 1.49999), { x: 2, y: 0.1 })
})

test("Nonlinear integer Handle drags use a fine derivative step", () => {
  const curve = drawing({
    params: { n: param.int(2, [1, 10]) },
    render({ n }, { Handle }) {
      return SVG({ canvas: sheet, children: Handle({ id: "curve", at: { x: n * n, y: 0 }, vary: ["n"] }) })
    },
  })
  const result = solveHandle(
    { drawing: curve, revision: "sq" },
    "curve",
    { x: 360, y: 0 },
    { ptrMm: { x: 40, y: 0 }, params: { n: 2 } },
  )
  assert.equal(result.params.n, 6)
})
