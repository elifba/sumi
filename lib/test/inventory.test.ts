import assert from "node:assert/strict"
import { test } from "node:test"
import { Canvas, SVG, convertUnit, Scene, renderSVG, withStyles } from "@elifba/sumi"
import { element } from "@elifba/sumi/core"

const canvas = Canvas({ width: 40, height: 30 })

test("Travel uses physical millimeters in all five units and counts only visible placements", () => {
  for (const unit of ["mm", "cm", "in", "pt", "px"] as const) {
    const n = convertUnit(1, "mm", unit)
    const tree = SVG({
      canvas: Canvas({ width: 40 * n, height: 30 * n, unit }),
      children: [
        element("defs", { children: element("line", { id: "bar", x1: 2 * n, x2: 5 * n, y1: 3 * n, y2: 7 * n }) }),
        element("g", {
          color: "navy",
          stroke: "currentcolor",
          "stroke-width": n / 2,
          children: [
            element("use", { href: "#bar" }),
            element("use", { href: "#bar", x: 6 * n, y: 8 * n }),
            element("use", { href: "#bar", display: "none" }),
            element("use", { href: "#bar", visibility: "hidden" }),
          ],
        }),
      ],
    })
    const scene = Scene(tree)
    const { plotter, laser, print } = scene.inventory()
    assert.equal(plotter.passes, 2)
    assert.equal(plotter.penLifts, 1)
    for (const [actual, expected] of [
      [plotter.penDown, 10],
      [plotter.penUp, 5],
      [laser.cutLength, 10],
      [print.minStroke, 0.5],
      [print.minMargin, 1.8],
    ] as const) {
      assert.ok(
        typeof actual === "number" && Math.abs(actual - expected) < 1e-10,
        unit + " " + actual + " vs " + expected,
      )
    }
    assert.equal(laser.openCount, 2)
    assert.equal(laser.duplicateSegments, 0)
    assert.deepEqual(print.swatches, ["navy"])
    assert.deepEqual(scene.inventory(), { unit: "mm", plotter, laser, print })
    print.swatches.push("red")
    assert.deepEqual(scene.inventory().print.swatches, ["navy"])
  }
})

test("A closing command contributes length, and repeated segments count in either direction", () => {
  const { plotter, laser } = Scene(
    SVG({
      canvas,
      children: element("path", {
        fill: "none",
        stroke: "black",
        d: "M0 0 H3 V4 Z M3 4 L0 0 M0 0 L3 4",
      }),
    }),
  ).inventory()
  assert.deepEqual(plotter, { penDown: 22, penUp: 5, passes: 3, penLifts: 2 })
  assert.deepEqual(laser, { closedCount: 1, openCount: 2, cutLength: 22, duplicateSegments: 2, nearClosedCount: 0 })
})

test("Near closure uses unrounded endpoints and includes exactly 0.01 mm", () => {
  const tree = SVG({
    canvas,
    children: element("path", { stroke: "red", d: "M0 1 H1 H0.00999 M1 2 H4 H1.01 M0 3 H1 H0.01001" }),
  })
  const { laser, print } = Scene(tree).inventory()
  assert.deepEqual(print.swatches, ["red"])
  assert.equal(laser.openCount, 3)
  assert.equal(laser.nearClosedCount, 2)
})

test("A fractional dash period ends in a gap without an extra pass or ink at the endpoint", () => {
  const scene = Scene(
    SVG({
      canvas,
      children: [
        element("line", { id: "dash", x2: 1, stroke: "green", "stroke-dasharray": "0.1 0.1" }),
        element("line", { id: "empty", x2: 1, y1: 1, y2: 1, stroke: "red", "stroke-dasharray": "0 2" }),
      ],
    }),
  )
  const { plotter, laser, print } = scene.inventory()
  assert.deepEqual(plotter, { penDown: 0.5, penUp: 0.4, passes: 5, penLifts: 4 })
  assert.equal(laser.cutLength, 2)
  assert.deepEqual(print.swatches, ["green"])
  assert.deepEqual(print.inkBounds, { x: 0, y: -0.5, width: 0.9, height: 1 })
  assert.equal(scene.distance("#dash", "#empty", "ink")[0]?.distance, null)
})

test("Dash measurements use the winning full-precision pattern even at zero SVG precision", () => {
  const drawing = SVG({
    canvas,
    children: element("g", {
      id: "group",
      stroke: "black",
      "stroke-dasharray": [0.125, 2],
      children: element("line", { id: "mark", x2: 1 }),
    }),
  })
  const styled = withStyles(drawing, { rules: { "#group": { dash: [0.375, 2] } } })
  const solid = withStyles(styled, { rules: { "#mark": { dash: "solid" } } })
  for (const [input, length] of [
    [drawing, 0.125],
    [styled, 0.375],
    [solid, 1],
  ] as const) {
    const tree = renderSVG(input, { precision: 0 })
    assert.equal(Scene(tree).inventory().plotter.penDown, length)
    assert.match(tree.svg, /stroke-dasharray="0 2"/)
  }
})

test("A dashed circle follows the arc with the pen down and the chord with the pen up", () => {
  const { plotter, laser, print } = Scene(
    SVG({
      canvas,
      children: element("circle", {
        cx: 10,
        cy: 10,
        r: 4,
        stroke: "blue",
        fill: "none",
        "stroke-dasharray": "1 1",
      }),
    }),
  ).inventory()
  assert.equal(plotter.passes, 13)
  assert.equal(plotter.penLifts, 12)
  assert.equal(plotter.penDown, 13)
  assert.ok(typeof plotter.penUp === "number" && Math.abs(plotter.penUp - 12 * 8 * Math.sin(1 / 8)) < 1e-10)
  assert.equal(laser.closedCount, 1)
  assert.equal(laser.cutLength, 8 * Math.PI)
  assert.notEqual(print.inkBounds, "incomplete")
})

test("A reflected quarter circle uses the ends of the painted sector for print clearance", () => {
  const scene = Scene(
    SVG({
      canvas,
      children: [
        element("circle", {
          id: "rim",
          r: 4,
          transform: "translate(10 10) scale(-1 1)",
          stroke: "navy",
          fill: "none",
          "stroke-width": 2,
          "stroke-dasharray": [2 * Math.PI, 30],
        }),
        element("circle", { id: "dot", cx: 13, cy: 10, r: 1 }),
      ],
    }),
  )
  const [rim] = scene.select("#rim")
  assert.deepEqual(rim?.inkBounds, { x: 5, y: 10, width: 5, height: 5 })
  assert.deepEqual(scene.clearance("#rim", "trim", "ink"), [5])
  assert.equal(scene.distance("#rim", "#dot", "ink")[0]?.distance, "needs-dom")
})

test("Dashes preserve arc length, transformed endpoints and phase across a following line", () => {
  const { plotter, laser } = Scene(
    SVG({
      canvas,
      children: element("path", {
        d: "M0 0 A5 5 0 0 1 10 0 H15",
        stroke: "navy",
        fill: "none",
        transform: "scale(2)",
        "stroke-dasharray": "2 2",
      }),
    }),
  ).inventory()
  assert.equal(plotter.passes, 6)
  assert.equal(plotter.penLifts, 5)
  assert.equal(laser.openCount, 1)
  assert.equal(laser.cutLength, 10 * Math.PI + 10)
  assert.equal(plotter.penDown, 10 * Math.PI - 10)
})

test("Bézier and elliptical dashes share a bounded error allowance with the cuts", () => {
  const style = { stroke: "blue", fill: "none", "stroke-dasharray": "0.6 0.6" }
  const { plotter, laser } = Scene(
    SVG({
      canvas,
      children: element("path", {
        ...style,
        d: "M0 0 C0 1 1 1 1 0",
      }),
    }),
  ).inventory()
  assert.equal(plotter.passes, 2)
  assert.ok(typeof plotter.penDown === "number" && Math.abs(plotter.penDown - 1.2) < 0.001)
  assert.ok(typeof laser.cutLength === "number" && Math.abs(laser.cutLength - 2) < 0.001)
  const oval = Scene(
    SVG({
      canvas,
      children: element("ellipse", {
        ...style,
        rx: 6,
        ry: 3,
        "stroke-dasharray": "2 1",
      }),
    }),
  ).inventory()
  assert.equal(oval.plotter.passes, 10)
  assert.ok(typeof oval.plotter.penDown === "number" && Math.abs(oval.plotter.penDown - 20) < 0.001)
  const uncertain = Scene(
    SVG({
      canvas,
      children: element("path", {
        ...style,
        d: "M0 0 C0 1 1 1 1 0",
        "stroke-dasharray": "0.5 0.5",
      }),
    }),
  ).inventory()
  assert.equal(uncertain.plotter.passes, "incomplete")
  assert.ok(typeof uncertain.plotter.penDown === "number" && Math.abs(uncertain.plotter.penDown - 1) < 0.001)
  assert.equal(uncertain.laser.openCount, 1)
})

test("A clipped cubic preserves the hidden dash phase and its original direction", () => {
  const crop = element("defs", {
    children: element("clipPath", { id: "crop", children: element("rect", { width: 0.5, height: 1 }) }),
  })
  const style = { stroke: "black", fill: "none", "clip-path": "url(#crop)", "stroke-dasharray": [0.6, 1] }
  const forward = element("path", { ...style, d: "M0 0C0 1 1 1 1 0" })
  const reverse = element("path", { ...style, d: "M1 0C1 1 0 1 0 0" })
  const { plotter, laser } = Scene(SVG({ canvas, children: [crop, forward, reverse] })).inventory()
  // The forward pass paints 0.6 mm. Only the last 0.4 mm of the reverse pass is visible.
  assert.equal(laser.openCount, 2)
  assert.equal(laser.duplicateSegments, 1)
  assert.ok(typeof laser.cutLength === "number" && Math.abs(laser.cutLength - 2) <= 0.001)
  assert.equal(plotter.passes, 2)
  assert.ok(typeof plotter.penDown === "number" && Math.abs(plotter.penDown - 1) <= 0.001)
  const boundary = element("path", { ...style, d: "M1 0C1 1 0 1 0 0", "stroke-dasharray": [1, 10] })
  const uncertain = Scene(SVG({ canvas, children: [crop, boundary] })).inventory()
  assert.equal(uncertain.plotter.passes, "incomplete")
  assert.ok(typeof uncertain.plotter.penDown === "number" && uncertain.plotter.penDown < 0.001)
  assert.equal(uncertain.laser.openCount, 1)
})

test("A strip through an ellipse preserves two arcs and omits an isolated tangent", () => {
  const crop = element("defs", {
    children: element("clipPath", { id: "crop", children: element("rect", { x: 7, width: 6, height: 20 }) }),
  })
  const { plotter, laser } = Scene(
    SVG({
      canvas,
      children: [
        crop,
        element("g", {
          stroke: "black",
          fill: "none",
          "clip-path": "url(#crop)",
          children: [
            element("ellipse", { cx: 10, cy: 10, rx: 6, ry: 3 }),
            element("ellipse", { cx: 19, cy: 10, rx: 6, ry: 3 }),
          ],
        }),
      ],
    }),
  ).inventory()
  assert.equal(laser.openCount, 2)
  assert.equal(laser.duplicateSegments, 0)
  assert.equal(plotter.passes, 2)
  assert.equal(plotter.penDown, laser.cutLength)
  assert.ok(typeof plotter.penUp === "number" && Math.abs(plotter.penUp - 3 * Math.sqrt(3)) < 1e-10)
  const step = Math.PI / (3 * 10000)
  let length = 0
  for (let i = 0; i < 10000; i++) {
    const t = Math.PI / 3 + (i + 0.5) * step
    length += 2 * step * Math.hypot(6 * Math.sin(t), 3 * Math.cos(t))
  }
  assert.ok(typeof laser.cutLength === "number" && Math.abs(laser.cutLength - length) <= 0.001)
})

test("Plotting keeps the dash phase through corners, resets at moves and clips after dashing", () => {
  const tree = SVG({
    canvas,
    children: [
      element("defs", {
        children: element("clipPath", { id: "crop", children: element("rect", { x: 1, y: 0, width: 8, height: 10 }) }),
      }),
      element("path", {
        d: "M0 1 H2 V5 M0 8 H12",
        "stroke-dasharray": "3 2",
        stroke: "black",
        fill: "none",
        "clip-path": "url(#crop)",
        transform: "scale(2)",
      }),
    ],
  })
  const { plotter, laser } = Scene(tree).inventory()
  // The clipped runs are (1,1)-(2,1)-(2,2), (2,4)-(2,5), (1,8)-(3,8) and (5,8)-(8,8), before scaling.
  assert.deepEqual(plotter, { passes: 4, penLifts: 3, penDown: 16, penUp: 2 * (4 + Math.sqrt(10)) })
  assert.equal(laser.cutLength, 26)
  assert.equal(laser.openCount, 2)
})

test("Nested crops intersect visible ink and cut paths in millimeters", () => {
  const scene = Scene(
    SVG({
      canvas,
      children: [
        element("defs", {
          children: [
            element("clipPath", { id: "outer", children: element("rect", { x: 4, y: 2, width: 8, height: 10 }) }),
            element("clipPath", { id: "inner", children: element("rect", { width: 10, height: 10 }) }),
          ],
        }),
        element("g", {
          transform: "translate(1 1)",
          "clip-path": "url(#outer)",
          children: element("g", {
            "clip-path": "url(#inner)",
            children: [
              element("path", { id: "triangle", d: "M0 0H12L0 12Z", fill: "navy" }),
              element("rect", { id: "gone", x: 1, y: 6, width: 1, height: 2, fill: "red" }),
              element("line", { id: "bar", y1: 9, y2: 9, x2: 20, stroke: "black", "stroke-width": 1 }),
            ],
          }),
        }),
      ],
    }),
  )
  assert.deepEqual(scene.select("#triangle")[0]?.inkBounds, { x: 5, y: 3, width: 6, height: 6 })
  assert.equal(scene.distance("#triangle", "#bar", "ink")[0]?.distance, 0.5)
  assert.equal(scene.distance("#gone", "#bar", "ink")[0]?.distance, null)
  const { plotter, laser, print } = scene.inventory()
  assert.equal(plotter.penDown, 6)
  assert.equal(laser.cutLength, 6)
  assert.equal(print.minMargin, 3)
  assert.deepEqual(print.swatches, ["navy", "black"])
  assert.deepEqual(print.inkBounds, { x: 5, y: 3, width: 6, height: 7.5 })
})

test("A rectangular crop tests the centerline and the ink extent independently", () => {
  const crop = element("clipPath", { id: "crop", children: element("rect", { width: 20, height: 20 }) })
  const drawing = (x: number) =>
    Scene(
      SVG({
        canvas,
        children: [
          element("defs", { children: crop }),
          element("circle", {
            id: "ring",
            cx: x,
            cy: 10,
            r: 4,
            stroke: "navy",
            "stroke-width": 2,
            fill: "none",
            "clip-path": "url(#crop)",
          }),
        ],
      }),
    )
  const inside = drawing(10).inventory()
  assert.equal(inside.plotter.penDown, 8 * Math.PI)
  assert.equal(inside.print.minStroke, 2)
  assert.deepEqual(inside.print.inkBounds, { x: 5, y: 5, width: 10, height: 10 })
  const partial = drawing(15.5).inventory()
  assert.equal(partial.laser.cutLength, 8 * Math.PI)
  assert.equal(partial.print.minStroke, "incomplete")
  const crossing = drawing(18).inventory()
  assert.ok(
    typeof crossing.plotter.penDown === "number" && Math.abs(crossing.plotter.penDown - (16 * Math.PI) / 3) < 1e-12,
  )
  assert.equal(crossing.laser.cutLength, crossing.plotter.penDown)
  assert.equal(crossing.laser.openCount, 1)
  assert.deepEqual(crossing.print.inkBounds, { x: 13, y: 5, width: 7, height: 10 })
  const edge = drawing(23).inventory()
  assert.deepEqual(edge.print.inkBounds, { x: 18, y: 6, width: 2, height: 8 })
  assert.deepEqual(edge.print.swatches, ["navy"])
  const outside = drawing(30)
  assert.deepEqual(outside.clearance("#ring", "trim", "ink"), [null])
  assert.equal(outside.inventory().laser.cutLength, 0)
  assert.deepEqual(outside.inventory().print.swatches, [])
})

test("A crop inside a ring keeps only the underlying fill", () => {
  const crop = element("defs", {
    children: element("clipPath", { id: "crop", children: element("rect", { x: 9, y: 9, width: 2, height: 2 }) }),
  })
  const paint = (fill: string) =>
    Scene(
      SVG({
        canvas,
        children: [
          crop,
          element("circle", {
            cx: 10,
            cy: 10,
            r: 4,
            fill,
            stroke: "navy",
            "stroke-width": 2,
            "clip-path": "url(#crop)",
          }),
        ],
      }),
    ).inventory().print
  assert.deepEqual(paint("red").swatches, ["red"])
  assert.equal(paint("none").inkBounds, null)
})

test("A narrow crop keeps six millimeters of a nearly straight arc", () => {
  const crop = element("defs", {
    children: element("clipPath", { id: "crop", children: element("rect", { x: 2, width: 6, height: 10 }) }),
  })
  for (const r of [1e10, 1e15, 1e18])
    for (const ry of [r, r / 2]) {
      const path = element("path", {
        d: `M0 5 A${r} ${ry} 0 0 1 10 5`,
        fill: "none",
        stroke: "black",
        "clip-path": "url(#crop)",
      })
      const inventory = Scene(SVG({ canvas, children: [crop, path] })).inventory()
      for (const length of [inventory.laser.cutLength, inventory.plotter.penDown])
        assert.ok(typeof length === "number" && Math.abs(length - 6) < 1e-10)
    }
})

test("A crop splits circular runs at the boundary after placing dashes in traversal order", () => {
  const crop = element("defs", {
    children: element("clipPath", { id: "crop", children: element("rect", { width: 10, height: 20 }) }),
  })
  const style = { stroke: "black", fill: "none", "clip-path": "url(#crop)" }
  const circle = Scene(
    SVG({
      canvas,
      children: [crop, element("circle", { ...style, cx: 10, cy: 10, r: 4, "stroke-dasharray": [Math.PI, Math.PI] })],
    }),
  ).inventory()
  assert.equal(circle.laser.openCount, 1)
  assert.equal(circle.laser.cutLength, 4 * Math.PI)
  assert.equal(circle.plotter.passes, 2)
  assert.ok(typeof circle.plotter.penDown === "number" && Math.abs(circle.plotter.penDown - 2 * Math.PI) < 1e-12)
  assert.ok(
    typeof circle.plotter.penUp === "number" && Math.abs(circle.plotter.penUp - 8 * Math.sin(Math.PI / 8)) < 1e-12,
  )
  const arc = Scene(
    SVG({
      canvas,
      children: [
        crop,
        element("g", {
          ...style,
          children: element("path", {
            d: "M6 10A4 4 0 0 1 14 10",
            transform: "translate(20 0) scale(-1 1)",
            "stroke-dasharray": [3 * Math.PI, 20],
          }),
        }),
      ],
    }),
  ).inventory()
  assert.equal(arc.laser.cutLength, 2 * Math.PI)
  assert.ok(typeof arc.plotter.penDown === "number" && Math.abs(arc.plotter.penDown - Math.PI) < 1e-12)
  assert.equal(arc.plotter.passes, 1)
})

test("A narrow strip exposes two separate circular arcs and a tangent exposes no length", () => {
  const drawing = Scene(
    SVG({
      canvas,
      children: [
        element("defs", {
          children: element("clipPath", { id: "strip", children: element("rect", { x: 8, width: 4, height: 24 }) }),
        }),
        element("g", {
          "clip-path": "url(#strip)",
          fill: "none",
          stroke: "black",
          children: [element("circle", { cx: 10, cy: 10, r: 4 }), element("circle", { cx: 16, cy: 10, r: 4 })],
        }),
      ],
    }),
  )
  const { plotter, laser } = drawing.inventory()
  assert.equal(laser.openCount, 2)
  assert.equal(laser.duplicateSegments, 0)
  assert.equal(plotter.passes, 2)
  assert.ok(typeof plotter.penDown === "number" && Math.abs(plotter.penDown - (8 * Math.PI) / 3) < 1e-12)
  assert.ok(typeof plotter.penUp === "number" && Math.abs(plotter.penUp - 4 * Math.sqrt(3)) < 1e-12)
})

test("Opposite traversals of a clipped arc count as duplicate cuts with no travel between them", () => {
  const { plotter, laser } = Scene(
    SVG({
      canvas,
      children: [
        element("defs", {
          children: element("clipPath", { id: "crop", children: element("rect", { width: 7, height: 20 }) }),
        }),
        element("g", {
          "clip-path": "url(#crop)",
          fill: "none",
          stroke: "black",
          children: [element("path", { d: "M6 10A4 4 0 0 1 14 10" }), element("path", { d: "M14 10A4 4 0 0 0 6 10" })],
        }),
      ],
    }),
  ).inventory()
  assert.equal(laser.duplicateSegments, 1)
  assert.equal(plotter.penUp, 0)
})

test("Luminance masks restrict plotter, laser and print without painting the mask itself", () => {
  for (const [fill, expected] of [
    ["white", 6],
    ["black", 0],
    ["gray", "incomplete"],
  ] as const) {
    const scene = Scene(
      SVG({
        canvas,
        children: [
          element("defs", {
            children: element("mask", {
              id: "m",
              maskUnits: "userSpaceOnUse",
              x: 4,
              y: 0,
              width: 10,
              height: 20,
              children: element("rect", { width: 10, height: 20, fill }),
            }),
          }),
          element("line", { id: "bar", y1: 5, y2: 5, x2: 20, stroke: "navy", "stroke-width": 2, mask: "url(#m)" }),
        ],
      }),
    )
    const { print, plotter, laser } = scene.inventory()
    assert.equal(plotter.penDown, expected)
    assert.equal(laser.cutLength, expected)
    assert.deepEqual(print.swatches, expected === "incomplete" ? expected : expected ? ["navy"] : [])
    assert.deepEqual(
      print.inkBounds,
      expected === "incomplete" ? expected : expected ? { x: 4, y: 4, width: 6, height: 2 } : null,
    )
  }
})

test("Mask layers add white paint and remove black paint in order", () => {
  const height = 20
  const layer = (x: number, width: number, fill: string) => element("rect", { x, width, height, fill })
  const cut = (x: number) =>
    Scene(
      SVG({
        canvas,
        children: [
          element("defs", {
            children: element("mask", {
              id: "m",
              maskUnits: "userSpaceOnUse",
              x: 0,
              y: 0,
              width: 20,
              height,
              children: [layer(0, 10, "white"), layer(10, 10, "white"), layer(0, 3, "black"), layer(x, 3, "black")],
            }),
          }),
          element("line", { y1: 5, y2: 5, x2: 20, stroke: "navy", "stroke-width": 2, mask: "url(#m)" }),
        ],
      }),
    ).inventory()
  const { plotter, laser, print } = cut(17)
  assert.equal(plotter.penDown, 14)
  assert.equal(laser.cutLength, 14)
  assert.deepEqual(print.inkBounds, { x: 3, y: 4, width: 14, height: 2 })
  assert.equal(cut(9).print.inkBounds, "incomplete")
})

test("A change of Profile updates print paint and ink without changing the solid cutting paths", () => {
  const drawing = SVG({
    canvas,
    children: element("rect", { class: "box", x: 2, y: 3, width: 8, height: 4, fill: "none", stroke: "blue" }),
  })
  const before = Scene(drawing).inventory()
  const after = Scene(withStyles(drawing, { paint: { ".box": { strokeWidth: 2, fill: "red" } } })).inventory()
  assert.deepEqual(after.laser, before.laser)
  assert.equal(after.laser.closedCount, 1)
  assert.equal(after.laser.cutLength, 24)
  assert.deepEqual(after.plotter, before.plotter)
  assert.equal(before.print.minMargin, 1.5)
  assert.deepEqual(before.print.swatches, ["blue"])
  assert.deepEqual(after.print, {
    minMargin: 1,
    minStroke: 2,
    swatches: ["red", "blue"],
    inkBounds: { x: 1, y: 2, width: 10, height: 6 },
  })
})

test("Curves use the path length budget and unresolved print bounds leave travel intact", () => {
  const doc = SVG({
    canvas,
    children: [
      element("path", { d: "M0 0 C0 1 1 1 1 0 M1 0 C1 1 0 1 0 0", transform: "scale(3)", stroke: "red", fill: "none" }),
      element("circle", { cx: 10, cy: 0, r: 2, stroke: "red", fill: "none" }),
      element("text", { children: "Label" }),
    ],
  })
  const { laser, plotter, print } = Scene(doc).inventory()
  assert.ok(typeof laser.cutLength === "number" && Math.abs(laser.cutLength - 12 - 4 * Math.PI) <= 0.001)
  assert.equal(laser.duplicateSegments, 1)
  assert.equal(plotter.penDown, laser.cutLength)
  assert.equal(plotter.penUp, 12)
  assert.equal(plotter.passes, 3)
  assert.equal(print.inkBounds, "incomplete")
  assert.equal(print.minMargin, "incomplete")
  assert.equal(print.minStroke, 1)
})

test("A blank sheet has no ink, travel, cuts or lifts", () => {
  const { print, plotter, laser } = Scene(SVG({ canvas })).inventory()
  assert.deepEqual(print, { minMargin: null, minStroke: null, inkBounds: null, swatches: [] })
  assert.deepEqual(plotter, { penDown: 0, penUp: 0, passes: 0, penLifts: 0 })
  assert.deepEqual(laser, { cutLength: 0, openCount: 0, closedCount: 0, nearClosedCount: 0, duplicateSegments: 0 })
})

test("Independent subpaths have butt caps and no connecting fill or join", () => {
  const { plotter, print } = Scene(
    SVG({
      canvas,
      children: element("path", {
        d: "M5 5H10 M5 10H10",
        stroke: "green",
        "stroke-width": 2,
      }),
    }),
  ).inventory()
  assert.equal(plotter.passes, 2)
  assert.deepEqual(print.swatches, ["green"])
  assert.deepEqual(print.inkBounds, { x: 5, y: 4, width: 5, height: 7 })
})

test("A curve beyond the length error budget keeps its known endpoints and counts", () => {
  const { plotter, laser } = Scene(
    SVG({
      canvas,
      children: element("path", {
        d: "M0 0 C0 1e9 1e9 1e9 1e9 0",
        stroke: "blue",
        fill: "none",
      }),
    }),
  ).inventory()
  assert.equal(laser.cutLength, "incomplete")
  assert.equal(laser.openCount, 1)
  assert.deepEqual(plotter, { penDown: "incomplete", penUp: 0, passes: 1, penLifts: 0 })
})

test("Zero-length closing commands do not report duplicate segments on touching squares", () => {
  const { laser } = Scene(
    SVG({
      canvas,
      children: [
        element("path", { fill: "none", stroke: "black", d: "M0 0 L10 0 L10 10 L0 10 L0 0 Z" }),
        element("path", { fill: "none", stroke: "black", d: "M10 10 L20 10 L20 20 L10 20 L10 10 Z" }),
      ],
    }),
  ).inventory()
  assert.equal(laser.closedCount, 2)
  assert.equal(laser.duplicateSegments, 0)
})
