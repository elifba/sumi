import assert from "node:assert/strict"
import { test } from "node:test"
import { Canvas, SVG, element, Scene } from "@roktas/sumi"

test("A zero corner radius keeps the transformed rectangle measurable", () => {
  const scene = Scene(
    SVG({
      size: 20,
      children: element("rect", { id: "box", width: 5, height: 3, rx: 0, ry: 1, transform: "rotate(30)" }),
    }),
  )
  assert.equal(scene.select("#box")[0]?.bboxKind.geometry, "analytic")
  assert.equal(scene.snapshot().nodes[1]?.pointsMm.length, 4)
})

test("Alignment compares extreme centers inclusively and spacing sorts without changing document order", () => {
  const scene = Scene(
    SVG({
      canvas: Canvas({ width: 40, height: 20 }),
      children: [
        [30, 2],
        [4, 2.01],
        [10, 2.005],
      ].map(([cx, cy], index) => element("circle", { id: "dot-" + index, cx, cy, r: index + 1 })),
    }),
  )
  assert.deepEqual(scene.spacing("#dot-*", "x"), [6, 20])
  assert.equal(scene.select("#d**t-*1").length, 1)
  assert.equal(scene.select("#dot-*t-1").length, 0)
  assert.equal(scene.aligned("#dot-*", "y"), true)
  assert.equal(scene.aligned("#dot-*", "y", 0.009), false)
  assert.deepEqual(
    scene.select("#dot-*").map((node) => node.id),
    ["dot-0", "dot-1", "dot-2"],
  )
  assert.deepEqual(scene.spacing("#none", "x"), [])
  assert.deepEqual(scene.aligned("#none", "x"), [])
  assert.throws(() => scene.spacing("#dot-1", "y"), RangeError)
  assert.throws(() => scene.aligned("#dot-*", "y", -1), RangeError)
})

test("Signed clearance measures the correct sheet edge in millimeters and keeps missing evidence distinct", () => {
  const scene = Scene(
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
  )
  assert.deepEqual(scene.clearance("#mark"), [5])
  assert.deepEqual(scene.clearance("#mark", "inner"), [-5])
  assert.deepEqual(scene.clearance("#mark", "bleed", "ink"), [9])
  assert.deepEqual(scene.clearance(".item", "trim", "ink"), [4, "needs-dom", null])
  assert.equal(scene.spacing(".item", "x"), "needs-dom")
  assert.equal(scene.aligned(".item", "y"), "needs-dom")
})

test("Rotated rectangle bounds include the tips of miter joins", () => {
  const scene = Scene(
    SVG({
      canvas: Canvas({ width: 20, height: 20 }),
      children: ["miter", "bevel"].map((join) =>
        element("rect", {
          id: join,
          x: 8,
          y: 8,
          width: 4,
          height: 4,
          transform: "rotate(45 10 10)",
          fill: "none",
          stroke: "black",
          "stroke-width": 2,
          "stroke-linejoin": join,
        }),
      ),
    }),
  )
  const [box] = scene.select("#miter")
  assert.ok(box?.inkBboxMm)
  assert.deepEqual(box.strokeBboxMm, box.inkBboxMm)
  const { x, y, w, h } = box.inkBboxMm
  for (const extent of [x, y, 20 - x - w, 20 - y - h]) assert.ok(Math.abs(extent - (10 - 3 * Math.SQRT2)) < 1e-10)
  assert.deepEqual(scene.clearance("#bevel", "trim", "ink"), ["needs-dom"])
})

test("Perpendicular ink gaps exclude the two half widths even when the boxes overlap", () => {
  const scene = Scene(
    SVG({
      canvas: Canvas({ width: 40, height: 40 }),
      children: [
        element("line", {
          id: "a",
          class: "pair",
          x1: 10,
          y1: 10,
          x2: 26,
          y2: 22,
          stroke: "black",
          "stroke-width": 0.4,
        }),
        element("line", {
          id: "b",
          class: "pair",
          x1: 6.4,
          y1: 14.8,
          x2: 22.4,
          y2: 26.8,
          stroke: "black",
          "stroke-width": 0.6,
        }),
      ],
    }),
  )
  const [pitch] = scene.pitch(".pair")
  const [gap] = scene.pitch(".pair", "ink")
  assert.ok(pitch !== undefined && Math.abs(pitch - 6) < 1e-12 && pitch >= 5.75)
  assert.ok(gap !== undefined && Math.abs(gap - 5.5) < 1e-12 && gap < 5.75)
  assert.deepEqual(scene.overlaps(".pair"), [{ a: "#a", b: "#b", overlaps: false }])
  for (const [basis, expected] of [
    ["centerline", 6],
    ["ink", 5.5],
  ] as const) {
    const distance = scene.distance("#a", "#b", basis)[0]?.distanceMm
    assert.ok(typeof distance === "number" && Math.abs(distance - expected) < 1e-12)
  }
})

test("Repeated placements keep occurrence keys and visit each pair once in document order", () => {
  const scene = Scene(
    SVG({
      canvas: Canvas({ width: 8, height: 4, unit: "cm" }),
      children: [
        element("defs", { children: element("circle", { id: "dot", cx: 1, cy: 1, r: 1 }) }),
        ...[0, 2, 3].map((x) => element("use", { id: "copy" + x, href: "#dot", class: "copy", x })),
      ],
    }),
  )
  assert.deepEqual(scene.overlaps(".copy", "#copy*"), [
    { a: "#copy0", b: "#copy2", overlaps: false },
    { a: "#copy0", b: "#copy3", overlaps: false },
    { a: "#copy2", b: "#copy3", overlaps: true },
  ])
  assert.deepEqual(scene.distance("#dot", "#dot"), [
    { a: "#copy0/#dot", b: "#copy2/#dot", distanceMm: 0 },
    { a: "#copy0/#dot", b: "#copy3/#dot", distanceMm: 10 },
    { a: "#copy2/#dot", b: "#copy3/#dot", distanceMm: 0 },
  ])
  assert.deepEqual(scene.contains("#copy0", "#copy0"), [])
  assert.deepEqual(scene.distance("#none", ".copy"), [])
})

test("Containment includes the boundary and checks the full segment across a concave region", () => {
  const scene = Scene(
    SVG({
      canvas: Canvas({ width: 20, height: 20 }),
      children: [
        element("polygon", { id: "u", points: "0,0 10,0 10,10 7,10 7,4 3,4 3,10 0,10" }),
        element("path", { id: "bridge", d: "M1 8H9" }),
        element("path", { id: "rim", d: "M3 4H7" }),
        element("circle", { id: "inside", cx: 5, cy: 2, r: 2 }),
        element("circle", { id: "hole", cx: 5, cy: 7, r: 1 }),
      ],
    }),
  )
  assert.equal(scene.contains("#u", "#bridge")[0]?.contains, false)
  assert.equal(scene.overlaps("#u", "#bridge")[0]?.overlaps, true)
  assert.deepEqual(scene.contains("#u", "#rim"), [{ a: "#u", b: "#rim", contains: true }])
  assert.equal(scene.overlaps("#rim", "#u")[0]?.overlaps, false)
  assert.equal(scene.contains("#u", "#inside")[0]?.contains, true)
  assert.equal(scene.contains("#inside", "#u")[0]?.contains, false)
  assert.equal(scene.distance("#u", "#hole")[0]?.distanceMm, 1)
  assert.equal(scene.overlaps("#u", "#hole")[0]?.overlaps, false)
})

test("Shared edges distinguish adjacent rectangles from coincident interiors", () => {
  const scene = Scene(
    SVG({
      canvas: Canvas({ width: 32, height: 20 }),
      children: [
        ...[0, 5, 10].map((x) => element("rect", { id: "r" + x, x, width: 10, height: 10 })),
        element("path", { id: "same", d: "M0 0V10H10V0Z" }),
        element("rect", { id: "tilted", width: 4, height: 4, transform: "translate(13 10) rotate(45)" }),
      ],
    }),
  )
  assert.equal(scene.overlaps("#r0", "#r5")[0]?.overlaps, true)
  assert.equal(scene.overlaps("#r0", "#r10")[0]?.overlaps, false)
  assert.equal(scene.overlaps("#r0", "#same")[0]?.overlaps, true)
  assert.equal(scene.distance("#r0", "#r10")[0]?.distanceMm, 0)
  assert.equal(scene.contains("#r0", "#same")[0]?.contains, true)
  const diagonal = scene.distance("#tilted", "#r0")[0]?.distanceMm
  assert.ok(typeof diagonal === "number" && Math.abs(diagonal - 3 / Math.SQRT2) < 1e-12)
})

test("Ink distance respects hollow strokes, butt caps, hidden paint and unknown geometry", () => {
  const scene = Scene(
    SVG({
      canvas: Canvas({ width: 24, height: 24 }),
      children: [
        element("circle", { id: "dot", cx: 10, cy: 10, r: 2 }),
        element("circle", { id: "ring", cx: 10, cy: 10, r: 8, fill: "none", stroke: "black", "stroke-width": 2 }),
        element("path", { id: "islands", d: "M9 9H11V11H9Z M21 9H23V11H21Z" }),
        element("rect", { id: "sheet", width: 24, height: 24 }),
        element("rect", {
          id: "frame",
          x: 2,
          y: 2,
          width: 16,
          height: 16,
          fill: "none",
          stroke: "black",
          "stroke-width": 2,
        }),
        element("line", { id: "line", x1: 2, y1: 10, x2: 5, y2: 10, stroke: "black", "stroke-width": 2 }),
        element("text", { id: "label", children: "A" }),
        element("rect", { id: "hidden", width: 24, height: 24, display: "none" }),
        element("path", { id: "arc", d: "M0 10A10 10 0 0 0 20 10" }),
      ],
    }),
  )
  assert.equal(scene.distance("#ring", "#dot")[0]?.distanceMm, 0)
  assert.equal(scene.distance("#ring", "#islands", "ink")[0]?.distanceMm, 2)
  assert.equal(scene.distance("#ring", "#sheet", "ink")[0]?.distanceMm, 0)
  for (const id of ["#ring", "#frame"]) assert.equal(scene.distance(id, "#dot", "ink")[0]?.distanceMm, 5)
  assert.equal(scene.distance("#line", "#dot", "ink")[0]?.distanceMm, 3)
  assert.equal(scene.contains("#hidden", "#dot")[0]?.contains, true)
  assert.equal(scene.distance("#hidden", "#dot", "ink")[0]?.distanceMm, null)
  assert.equal(scene.distance("#label", "#dot")[0]?.distanceMm, "needs-dom")
  assert.equal(scene.overlaps("#dot", "#arc")[0]?.overlaps, false)
  const gap = scene.distance("#dot", "#arc")[0]?.distanceMm
  assert.ok(typeof gap === "number" && Math.abs(gap - 8) < 1e-12)
})

test("Curve distances use radial extrema, group members and visible stroke widths", () => {
  const scene = Scene(
    SVG({
      canvas: Canvas({ width: 50, height: 50 }),
      children: [
        element("g", {
          id: "pair",
          children: [
            element("ellipse", { id: "oval", cx: 10, cy: 10, rx: 4, ry: 2, stroke: "blue", "stroke-width": 2 }),
            element("rect", { x: 1, y: 1, width: 2, height: 2 }),
          ],
        }),
        element("path", { id: "arch", d: "M6 4Q10 8 14 4" }),
        element("circle", { id: "tangent", cx: 10, cy: 7, r: 1 }),
        element("circle", { id: "inside", cx: 10, cy: 10, r: 1 }),
        element("circle", { id: "ring", cx: 10, cy: 10, r: 8, stroke: "black", "stroke-width": 2, fill: "none" }),
        element("circle", { id: "right", cx: 20, cy: 10, r: 2 }),
        element("ellipse", { id: "next", cx: 25, cy: 10, rx: 3, ry: 2 }),
        element("text", { id: "label", children: "?" }),
      ],
    }),
  )
  assert.equal(scene.distance("#arch", "#oval")[0]?.distanceMm, 2)
  assert.equal(scene.distance("#arch", "#tangent")[0]?.distanceMm, 0)
  assert.equal(scene.overlaps("#arch", "#tangent")[0]?.overlaps, false)
  assert.equal(scene.overlaps("#inside", "#pair")[0]?.overlaps, true)
  assert.equal(scene.distance("#right", "#pair")[0]?.distanceMm, 4)
  assert.equal(scene.distance("#pair", "#right", "ink")[0]?.distanceMm, 3)
  assert.equal(scene.distance("#oval", "#ring", "ink")[0]?.distanceMm, 2)
  assert.equal(scene.distance("#next", "#oval", "ink")[0]?.distanceMm, 7)
  assert.equal(scene.distance("#pair", "#label")[0]?.distanceMm, "needs-dom")
})

test("A spanning segment measures curve extrema, crossings and tangencies in its own frame", () => {
  const scene = Scene(
    SVG({
      canvas: Canvas({ width: 40, height: 40 }),
      children: [
        element("g", {
          transform: "translate(30 0) rotate(90) scale(2)",
          children: [
            element("path", { id: "arch", d: "M2 2Q6 10 10 2" }),
            element("path", { id: "arc", d: "M2 2A4 3 0 0 0 10 2" }),
            element("ellipse", { id: "oval", cx: 6, cy: 4, rx: 4, ry: 2 }),
            element("path", { id: "above", d: "M12 8H0" }),
            element("path", { id: "touch", d: "M0 6H12" }),
            element("path", { id: "cross", d: "M0 4H12" }),
            element("path", { id: "short", d: "M2 6H3" }),
            element("rect", { id: "frame", x: 1, y: 1, width: 10, height: 5 }),
          ],
        }),
        element("ellipse", { id: "tilted", cx: 10, cy: 10, rx: 5, ry: 3, transform: "rotate(45 10 10)" }),
        element("polygon", { id: "diamond", points: "10,2 18,10 10,18 2,10" }),
        element("polygon", { id: "narrow", points: "10,4 4,10 10,16 16,10" }),
        element("polygon", { id: "notch", points: "0,0 20,0 20,20 10,10 0,20" }),
        element("line", { id: "diagonal", x1: 0, y1: 10, x2: 20, y2: 30 }),
      ],
    }),
  )
  for (const id of ["#arch", "#oval"]) {
    assert.equal(scene.distance(id, "#above")[0]?.distanceMm, 4)
    assert.equal(scene.distance("#touch", id)[0]?.distanceMm, 0)
    assert.equal(scene.overlaps(id, "#touch")[0]?.overlaps, false)
    assert.equal(scene.overlaps("#cross", id)[0]?.overlaps, true)
    assert.equal(scene.contains("#frame", id)[0]?.contains, true)
  }
  assert.equal(scene.distance("#arc", "#above")[0]?.distanceMm, 6)
  const short = scene.distance("#arch", "#short")[0]?.distanceMm
  assert.ok(typeof short === "number" && Math.abs(short - 2 * Math.SQRT2) < 1e-12)
  assert.equal(scene.overlaps("#short", "#arch")[0]?.overlaps, false)
  assert.equal(scene.contains("#diamond", "#tilted")[0]?.contains, true)
  assert.equal(scene.contains("#narrow", "#tilted")[0]?.contains, false)
  assert.equal(scene.contains("#notch", "#tilted")[0]?.contains, "needs-dom")
  const gap = scene.distance("#diagonal", "#tilted")[0]?.distanceMm
  assert.ok(typeof gap === "number" && Math.abs(gap - (5 * Math.SQRT2 - 3)) < 1e-12)
})

test("Finite segments distinguish curve crossings, endpoint contact and ellipse interiors", () => {
  const scene = Scene(
    SVG({
      canvas: Canvas({ width: 40, height: 40 }),
      children: [
        element("path", { id: "arch", d: "M2 2Q6 10 10 2" }),
        element("path", { id: "arc", d: "M2 2A4 3 0 0 0 10 2" }),
        element("ellipse", { id: "oval", cx: 6, cy: 2, rx: 4, ry: 3 }),
        element("path", { id: "inside", d: "M5 2H7" }),
        element("path", { id: "outside", d: "M13 2H11" }),
        element("path", { id: "tip", d: "M1 2H2" }),
        element("path", { id: "cross", d: "M1 3H4" }),
        element("path", { id: "touch", d: "M5 5H7" }),
        element("path", { id: "above", d: "M7 7H5" }),
        element("path", { id: "wave", d: "M0 6C4 18 8 2 12 14" }),
        element("path", { id: "middle", d: "M5 10H7" }),
        element("path", { id: "end", d: "M6 10H8" }),
        element("path", { id: "flat", d: "M3 10Q6 10 9 10" }),
      ],
    }),
  )
  for (const id of ["#arch", "#arc", "#oval"]) {
    assert.equal(scene.distance("#outside", id)[0]?.distanceMm, 1)
    assert.equal(scene.distance(id, "#tip")[0]?.distanceMm, 0)
    assert.equal(scene.overlaps("#tip", id)[0]?.overlaps, false)
    assert.equal(scene.overlaps(id, "#cross")[0]?.overlaps, true)
    assert.equal(scene.distance("#cross", id)[0]?.distanceMm, 0)
    assert.equal(scene.distance(id, "#above")[0]?.distanceMm, id === "#arch" ? 1 : 2)
  }
  for (const id of ["#arc", "#oval"]) {
    assert.equal(scene.distance("#touch", id)[0]?.distanceMm, 0)
    assert.equal(scene.overlaps(id, "#touch")[0]?.overlaps, false)
  }
  assert.equal(scene.overlaps("#inside", "#oval")[0]?.overlaps, true)
  assert.equal(scene.distance("#inside", "#oval")[0]?.distanceMm, 0)
  assert.equal(scene.overlaps("#inside", "#arc")[0]?.overlaps, false)
  assert.equal(scene.overlaps("#middle", "#wave")[0]?.overlaps, true)
  assert.equal(scene.overlaps("#end", "#wave")[0]?.overlaps, false)
  assert.equal(scene.overlaps("#flat", "#middle")[0]?.overlaps, true)
})

test("Rotating a tangent preserves contact and a nearby gap before SVG rounding", () => {
  for (const angle of [1, 37, 89, 128, 233, 357])
    for (const span of [1, 6]) {
      const scene = Scene(
        SVG({
          canvas: Canvas({ width: 200, height: 200 }),
          children: element("g", {
            transform: `translate(100 100) rotate(${angle})`,
            children: [
              element("path", { id: "arch", d: "M2 2Q6 10 10 2" }),
              element("path", { id: "touch", d: `M${6 - span} 6H${6 + span}` }),
              element("path", { id: "near", d: `M${6 - span} 6.000000001H${6 + span}` }),
              element("rect", { id: "frame", x: 1, y: 1, width: 10, height: 5 }),
            ],
          }),
        }),
      )
      assert.equal(scene.overlaps("#touch", "#arch")[0]?.overlaps, false)
      assert.equal(scene.distance("#touch", "#arch")[0]?.distanceMm, 0)
      assert.equal(scene.contains("#frame", "#arch")[0]?.contains, true)
      const gap = scene.distance("#near", "#arch")[0]?.distanceMm
      assert.ok(typeof gap === "number" && Math.abs(gap - 1e-9) < 1e-12)
    }
})

test("Straight paths distinguish crossings, shared endpoints and separate subpaths", () => {
  const scene = Scene(
    SVG({
      canvas: Canvas({ width: 25, height: 25 }),
      children: [
        element("path", { id: "bar", d: "M1 5H9" }),
        element("path", { id: "cross", d: "M5 0V10" }),
        element("path", { id: "end", d: "M9 5V10" }),
        element("path", { id: "split", d: "M1 5H3 M7 5H9" }),
        element("path", { id: "compound", d: "M1 1H9V9H1Z M2 2H8V8H2Z" }),
        element("path", { id: "far", d: "M20 20Q20 21 21 21" }),
      ],
    }),
  )
  assert.equal(scene.overlaps("#bar", "#cross")[0]?.overlaps, true)
  assert.equal(scene.overlaps("#bar", "#end")[0]?.overlaps, false)
  assert.equal(scene.distance("#split", "#cross")[0]?.distanceMm, 2)
  assert.equal(scene.contains("#split", "#bar")[0]?.contains, false)
  assert.equal(scene.contains("#compound", "#bar")[0]?.contains, true)
  assert.equal(scene.overlaps("#far", "#compound")[0]?.overlaps, false)
})

test("Compound polygons respect holes, nested winding and disconnected islands", () => {
  const outer = "M1 1H19V19H1Z",
    inner = "M5 5H15V15H5Z"
  const scene = Scene(
    SVG({
      canvas: Canvas({ width: 25, height: 25 }),
      children: [
        element("path", { id: "same", d: outer + inner }),
        element("path", { id: "ring", d: outer + inner, "fill-rule": "evenodd" }),
        element("path", { id: "reverse", d: outer + "M5 5V15H15V5Z" }),
        element("path", { id: "crossing", d: outer + "M10 10H20V20H10Z" }),
        element("path", { id: "islands", d: "M1 1H4V4H1Z M16 16H19V19H16Z" }),
        element("rect", { id: "sheet", x: 2, y: 2, width: 16, height: 16 }),
        element("rect", { id: "hole", x: 5, y: 5, width: 10, height: 10 }),
        element("circle", { id: "dot", cx: 10, cy: 10, r: 2 }),
        element("circle", { id: "wide", cx: 10, cy: 10, r: 7 }),
      ],
    }),
  )
  for (const ring of ["#ring", "#reverse"]) {
    assert.equal(scene.contains(ring, "#sheet")[0]?.contains, false)
    assert.equal(scene.contains(ring, "#hole")[0]?.contains, false)
    assert.equal(scene.contains(ring, "#islands")[0]?.contains, true)
    assert.equal(scene.overlaps(ring, "#hole")[0]?.overlaps, false)
    assert.equal(scene.distance(ring, "#dot", "ink")[0]?.distanceMm, 3)
    assert.equal(scene.overlaps(ring, "#dot")[0]?.overlaps, false)
    assert.equal(scene.overlaps(ring, "#wide")[0]?.overlaps, true)
  }
  assert.equal(scene.contains("#same", "#wide")[0]?.contains, true)
  assert.equal(scene.contains("#crossing", "#dot")[0]?.contains, true)
  assert.equal(scene.contains("#ring", "#reverse")[0]?.contains, true)
  assert.equal(scene.overlaps("#islands", "#dot")[0]?.overlaps, false)
})

function rect(x: number, y: number, width: number, height: number) {
  return element("rect", { x, y, width, height })
}

test("A group covers targets across shared edges and overlaps but preserves gaps and holes", () => {
  const scene = Scene(
    SVG({
      canvas: Canvas({ width: 20, height: 20 }),
      children: [
        element("g", { id: "tiles", children: [rect(0, 0, 5, 10), rect(5, 0, 5, 10)] }),
        element("g", { id: "layers", children: [rect(0, 0, 6, 10), rect(4, 0, 6, 10)] }),
        element("g", { id: "gap", children: [rect(0, 0, 4, 10), rect(6, 0, 4, 10)] }),
        element("g", {
          id: "segments",
          children: [element("path", { d: "M0 0H5" }), element("path", { d: "M5 0H10" })],
        }),
        element("g", {
          id: "dots",
          children: [element("circle", { cx: 1, cy: 1, r: 1 }), element("circle", { cx: 9, cy: 9, r: 1 })],
        }),
        element("g", {
          id: "frame",
          children: [rect(0, 0, 10, 4), rect(0, 6, 10, 4), rect(0, 0, 4, 10), rect(6, 0, 4, 10)],
        }),
        element("circle", { id: "disk", cx: 5, cy: 5, r: 4 }),
        element("path", { id: "square", d: "M0 0H10V10H0Z" }),
        element("path", { id: "rim", d: "M0 0H10" }),
      ],
    }),
  )
  assert.equal(scene.contains("#segments", "#rim")[0]?.contains, true)
  assert.equal(scene.contains("#dots", "#disk")[0]?.contains, false)
  for (const id of ["#tiles", "#layers", "#gap", "#frame"]) {
    const solid = id === "#tiles" || id === "#layers"
    assert.equal(scene.contains(id, "#disk")[0]?.contains, solid)
    assert.equal(scene.contains(id, "#square")[0]?.contains, solid)
    assert.equal(scene.contains(id, "#rim")[0]?.contains, id !== "#gap")
  }
})

test("A large selection stops before expanding more than 200,000 pairs", () => {
  const dot = element("circle", { class: "dot", r: 1 })
  const scene = Scene(
    SVG({ canvas: Canvas({ width: 10, height: 10 }), children: Array.from({ length: 633 }, () => dot) }),
  )
  assert.throws(() => scene.overlaps(".dot"), /pair limit/)
})
