import assert from "node:assert/strict"
import { test } from "node:test"
import {
  Canvas,
  SVG,
  Scene,
  renderSVG,
  G,
  Path,
  Style,
  hashes,
  provenance as buildProvenance,
  type Child,
} from "@elifba/sumi"
import { element } from "@elifba/sumi/core"
import { checkLocks, diff, BaselineError, type Side } from "@elifba/sumi/audit"
import { decodeScene, decodeDiff, type Provenance } from "@elifba/sumi/wire"

const canvas = Canvas({ width: 100, height: 50 })
const provenance = {
  matrix: "pair.tsx",
  variantId: "front",
  renderOrderIndex: 0,
  inputsSha256: "1".repeat(64),
  geometryHash: "2".repeat(64),
  styleHash: "3".repeat(64),
  sumiVersion: "0.1.0",
} satisfies Provenance
function side(children: Child, sheet = canvas): Side {
  const snapshot = Scene(SVG({ canvas: sheet, children })).snapshot()
  return { snapshot, provenance }
}
function line(dx = 0, dy = 0, stroke = "black") {
  return side(
    element("g", {
      id: "frame",
      children: element("line", { id: "cut", x1: 1 + dx, y1: 1 + dy, x2: 5 + dx, y2: 5 + dy, stroke }),
    }),
  )
}
const locks = ["#cut", "front#frame"]

test("Evidence sorts source paths and Locks agree with the corresponding diff", async () => {
  const tree = renderSVG(SVG({ canvas, children: element("circle", { r: 3 }) }))
  const selection = { params: {}, profile: null, style: {}, rules: {} }
  const sources = new Map([
    ["z", "1".repeat(64)],
    ["a", "2".repeat(64)],
  ])
  const first = await buildProvenance(tree, selection, { sources })
  assert.deepEqual(first, await buildProvenance(tree, selection, { sources: new Map([...sources].toReversed()) }))
  await assert.rejects(buildProvenance(tree, selection, { sources: new Map([["a", "invalid"]]) }), TypeError)
  assert.deepEqual(checkLocks(line(), line(), locks), { incomplete: false, lockViolations: [] })
  const moved = checkLocks(line(), line(3), locks)
  assert.ok(moved.lockViolations.length)
  assert.deepEqual(moved.lockViolations, diff(line(), line(3), { locks }).lockViolations)
})

async function orb(color: string) {
  const gradient = element("radialGradient", {
    id: "orb",
    children: element("stop", { offset: 0, "stop-color": color }),
  })
  const tree = renderSVG(
    SVG({
      canvas,
      children: [
        element("defs", { children: gradient }),
        element("circle", { id: "ball", r: 4 }),
        Style({ rules: { "#ball": { fill: "url(#orb)" } } }),
      ],
    }),
  )
  const snapshot = decodeScene(JSON.parse(JSON.stringify(Scene(tree).snapshot())))
  return { snapshot, provenance: { ...provenance, ...(await hashes(tree, canvas)) } }
}

test("A changed paint server identifies the affected occurrence after a snapshot round trip", async () => {
  const a = await orb("purple"),
    b = await orb("navy")
  const result = diff(a, b)
  assert.equal(result.verdict, "style-only")
  assert.equal(result.sameGeometry, true)
  assert.equal(result.sameStyle, false)
  assert.deepEqual(
    result.styleOnlyChanged.map((entry) => entry.stableKey),
    ["#ball"],
  )
  delete a.snapshot.paintServers
  assert.equal(diff(a, b).verdict, "incomplete")
})

test("Element Locks compare descendant motion in millimeters, independently of paint and rounded output", () => {
  const a = line()
  for (const x of [0.009, 0.01, 0.011]) {
    const report = diff(a, line(x), { locks })
    assert.equal(report.verdict, x > 0.01 ? "lock-violation" : "geometry-changed")
    assert.equal(report.moved.length, 3)
    assert.ok(report.moved.every((d) => Math.abs(d.dx - x) < 1e-12 && d.dy === 0))
  }
  assert.deepEqual(
    diff(a, line(0.008, 0.008), { locks }).lockViolations,
    locks.map((target) => ({ target, reason: "moved" })),
  )
  const paint = diff(a, line(0, 0, "red"), { locks })
  assert.equal(paint.verdict, "style-only")
  assert.equal(paint.styleOnlyChanged[0]?.after.stroke, "red")
  assert.equal(paint.sameGeometry, true)
  assert.match(diff(a, line(1, 2, "red")).moved.at(-1)?.detail ?? "", /Style/)
  const diagonal = side(element("line", { id: "cut", x1: 1, y1: 5, x2: 5, y2: 1, stroke: "black" }))
  const result = diff(a, diagonal, { locks })
  const cut = result.geometryChanged.find((d) => d.stableKey === "#cut")
  assert.ok(cut)
  assert.deepEqual(cut.beforeBounds, cut.afterBounds)
  assert.deepEqual(result.lockViolations, [
    { target: "#cut", reason: "geometry-changed" },
    { target: "front#frame", reason: "removed" },
  ])
})

function path(d: string) {
  return renderSVG(SVG({ canvas, children: element("path", { id: "p", transform: "scale(1000)", d }) }))
}

test("Path provenance compares topology, arc flags and control points before rounding", () => {
  const arch = G.path({ x: 0, y: 20 }).cubic({ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 })
  const original = side(Path({ id: "p", d: arch }))
  const divided = side(Path({ id: "p", d: arch.insert(arch.top()) }))
  assert.deepEqual(diff(original, divided, { locks: ["#p"] }).lockViolations, [
    { target: "#p", reason: "geometry-changed" },
  ])
  const a = path("M0 0 C0.01 0 0.02 0 0.03 0")
  const b = path("M0 0 C0.01004 0 0.02 0 0.03 0")
  assert.equal(a.svg, b.svg)
  const input = (tree: typeof a) => ({ snapshot: Scene(tree).snapshot(), provenance })
  const options = { locks: ["#p"] }
  assert.equal(diff(input(a), input(b), options).verdict, "lock-violation")
  for (const [first, last] of [
    ["M0 0 L1 0", "M0 0 H1"],
    ["M0 0 L1 0 L2 0", "M0 0 L1 0 M1 0 L2 0"],
    ["M0 0 A1 1 0 0 1 2 0", "M0 0 A1 1 0 0 0 2 0"],
  ] as const) {
    assert.equal(diff(input(path(first)), input(path(last)), options).lockViolations[0]?.reason, "geometry-changed")
  }
})

test("Scoped Locks require the reference cell and use both full digests for a Variant", () => {
  const a = line()
  const options = { locks: ["front"] }
  assert.throws(() => diff(a, a, { locks: ["back#cut"] }), BaselineError)
  assert.throws(() => diff(a, a, { locks: ["#absent"] }), BaselineError)
  assert.throws(() => diff({ ...a, provenance: null }, a, { locks }), BaselineError)
  assert.throws(() => diff(a, { ...a, provenance: { ...provenance, variantId: "back" } }, options), /same Matrix cell/)
  assert.equal(diff(a, { ...a, provenance: null }, options).verdict, "incomplete")
  const reordered = { ...a, provenance: { ...provenance, renderOrderIndex: 2 } }
  assert.equal(diff(a, reordered, options).verdict, "identical")
  for (const key of ["geometryHash", "styleHash"] as const) {
    const changed = {
      ...a,
      provenance: { ...provenance, [key]: provenance[key].slice(0, -1) + "f" },
    }
    const drift = diff(a, changed)
    assert.equal(drift.verdict, "incomplete")
    assert.equal(drift.unresolved[0]?.stableKey, "/svg")
    assert.equal(
      diff(a, changed, options).lockViolations[0]?.reason,
      key === "styleHash" ? "style-changed" : "geometry-changed",
    )
  }
})

test("Unresolved metrics and ambiguous anonymous keys take precedence over equal digests", () => {
  const text = side(element("text", { id: "label", children: "Hi" }))
  const unknown = diff(text, text)
  assert.equal(unknown.verdict, "incomplete")
  assert.equal(unknown.unresolved.length, 2)
  assert.ok(!("sameGeometry" in unknown))
  assert.throws(() => diff(text, text, { locks: ["#label"] }), BaselineError)
  const missing = line()
  const node = missing.snapshot.nodes.at(-1)
  assert.ok(node)
  node.points = []
  assert.equal(diff(line(), missing, { locks }).verdict, "incomplete")
  const dots = (...positions: number[]) => side(positions.map((cx) => element("circle", { cx, cy: 5, r: 1 })))
  const target = "/svg/circle[0]"
  assert.equal(diff(dots(3, 5), dots(3.009, 5.009), { locks: [target] }).verdict, "geometry-changed")
  assert.equal(diff(dots(3, 5), dots(5, 3), { locks: [target] }).lockViolations[0]?.reason, "ambiguous")
  const report = diff(dots(3, 5), dots(1, 3, 5), { locks: [target] })
  assert.equal(report.verdict, "lock-violation")
  assert.equal(report.lockViolations[0]?.reason, "ambiguous")
  assert.ok(report.unresolved.some((d) => d.stableKey === target))
})

test("A missing descendant measurement prevents a Lock even when the candidate removed the group", () => {
  const original = line()
  const child = original.snapshot.nodes.at(-1)
  assert.ok(child)
  child.points = []
  for (const candidate of [side([]), side(element("g", { id: "frame" }))]) {
    assert.throws(() => diff(original, candidate, { locks: ["#frame"] }), BaselineError)
  }
})

test("A proven descendant breach survives missing provenance elsewhere in the group", () => {
  const fixed = element("circle", { id: "second", cx: 10, cy: 5, r: 1 })
  const pair = (x: number) =>
    side(
      element("g", {
        id: "frame",
        children: [element("circle", { id: "first", cx: x, cy: 5, r: 1 }), fixed],
      }),
    )
  const b = pair(3)
  const second = b.snapshot.nodes.at(-1)
  assert.ok(second)
  second.points = []
  const report = diff(pair(2), b, { locks: ["#frame"] })
  assert.equal(report.verdict, "lock-violation")
  assert.equal(report.lockViolations[0]?.target, "#frame")
  assert.ok(report.unresolved.some((delta) => delta.stableKey === "#second"))
})

test("Physical trim and a thousand translations survive the strict wire decoder", () => {
  const many = (dx: number) =>
    side(Array.from({ length: 1000 }, (_, i) => element("circle", { id: "c" + i, cx: i + dx, cy: 5, r: 1 })))
  const report = diff(many(0), many(2), { mode: "sequence" })
  assert.equal(report.moved.length, 1001)
  assert.deepEqual(decodeDiff(JSON.parse(JSON.stringify(report))), report)
  for (const invalid of [
    { schemaVersion: "sumi.diff/2" },
    { unknown: 1 },
    { moved: [{ ...report.moved[0], dx: Infinity }] },
    { moved: [report.moved[0], report.moved[0]] },
    { verdict: "lock-violation" },
  ])
    assert.throws(() => decodeDiff({ ...report, ...invalid }))
  assert.equal(diff(side([]), side([], Canvas({ width: 10, height: 5, unit: "cm" }))).sizeDiff, false)
  assert.equal(diff(side([]), side([], Canvas({ width: 100, height: 51 }))).sizeDiff, true)
})

const grad = (color: string) =>
  element("defs", {
    children: element("radialGradient", { id: "g", children: element("stop", { offset: 0, "stop-color": color }) }),
  })

test("Missing paint server provenance reports unresolved when hashes drift or are absent", () => {
  const a = side([grad("red"), element("rect", { id: "r", width: 5, height: 5, fill: "url(#g)" })])
  const b = side([grad("blue"), element("rect", { id: "r", width: 5, height: 5, fill: "url(#g)" })])
  const strippedA = { ...a, snapshot: { ...a.snapshot } }
  delete strippedA.snapshot.paintServers
  const strippedB = { ...b, snapshot: { ...b.snapshot } }
  delete strippedB.snapshot.paintServers
  const drifted = diff(strippedA, {
    ...strippedB,
    provenance: { ...provenance, styleHash: "4".repeat(64) },
  })
  assert.equal(drifted.verdict, "incomplete")
  assert.ok(drifted.unresolved.some((item) => item.stableKey === "#r" && item.detail?.includes("paint server")))
  const unhashed = diff(
    { snapshot: strippedA.snapshot, provenance: null },
    { snapshot: strippedB.snapshot, provenance: null },
  )
  assert.equal(unhashed.verdict, "incomplete")
  assert.ok(unhashed.unresolved.some((item) => item.stableKey === "#r" && item.detail?.includes("paint server")))
  assert.throws(() => decodeScene({ ...a.snapshot, paintServers: { bad: "{}" } }), /Invalid paint server key/)
})

const clipSnapshot = (r: number) =>
  Scene(
    SVG({
      canvas,
      children: [
        element("defs", { children: element("clipPath", { id: "c", children: element("circle", { r }) }) }),
        element("rect", { id: "box", width: 20, height: 20, "clip-path": "url(#c)" }),
      ],
    }),
  ).snapshot()

const maskedSnapshot = (fill: string, width: number) =>
  Scene(
    SVG({
      canvas,
      children: [
        element("defs", {
          children: element("mask", { id: "m", children: element("rect", { width, height: 10, fill }) }),
        }),
        element("rect", { id: "box", width: 20, height: 20, mask: "url(#m)" }),
      ],
    }),
  ).snapshot()

const shadowSnapshot = (filter?: string) =>
  Scene(
    SVG({
      canvas,
      children: element("rect", { id: "box", width: 4, height: 4, ...(filter && { filter }) }),
    }),
  ).snapshot()

test("Changed masks, clip paths, and drop-shadow filters are detected without Provenance (X03, X04)", () => {
  const clipDiff = diff(
    { snapshot: clipSnapshot(10), provenance: null },
    { snapshot: clipSnapshot(8), provenance: null },
  )
  assert.equal(clipDiff.verdict, "geometry-changed")
  assert.ok(clipDiff.geometryChanged.some((item) => item.stableKey === "#box" && item.detail?.includes("Clip path")))
  const strippedClip = clipSnapshot(10)
  delete strippedClip.resources
  assert.equal(
    diff({ snapshot: strippedClip, provenance: null }, { snapshot: clipSnapshot(8), provenance: null }).verdict,
    "incomplete",
  )
  assert.throws(() => decodeScene({ ...clipSnapshot(10), resources: { bad: "{}" } }), /Invalid resource key/)

  assert.equal(
    diff(
      { snapshot: maskedSnapshot("white", 10), provenance: null },
      { snapshot: maskedSnapshot("white", 6), provenance: null },
    ).verdict,
    "geometry-changed",
  )
  assert.equal(
    diff(
      { snapshot: maskedSnapshot("white", 10), provenance: null },
      { snapshot: maskedSnapshot("gray", 10), provenance: null },
    ).verdict,
    "style-only",
  )
  const driftedProvenance = { ...provenance, geometryHash: "5".repeat(64) }
  const fullMaskDiff = diff(
    { snapshot: maskedSnapshot("white", 10), provenance },
    { snapshot: maskedSnapshot("white", 6), provenance: driftedProvenance },
  )
  assert.equal(fullMaskDiff.verdict, "geometry-changed")
  assert.ok(fullMaskDiff.geometryChanged.some((item) => item.stableKey === "#box" && item.detail?.includes("Mask")))
  const fullClipDiff = diff(
    { snapshot: clipSnapshot(10), provenance },
    { snapshot: clipSnapshot(8), provenance: driftedProvenance },
  )
  assert.equal(fullClipDiff.verdict, "geometry-changed")
  assert.ok(
    fullClipDiff.geometryChanged.some((item) => item.stableKey === "#box" && item.detail?.includes("Clip path")),
  )

  const shadowDiff = diff(
    { snapshot: shadowSnapshot(), provenance: null },
    { snapshot: shadowSnapshot("drop-shadow(4px 0px 0px rgba(0, 0, 0, 1))"), provenance: null },
  )
  assert.equal(shadowDiff.verdict, "style-only")
  assert.ok(shadowDiff.styleOnlyChanged.some((item) => item.stableKey === "#box"))
  assert.equal(shadowDiff.sameStyle, false)
  assert.equal(shadowDiff.sameGeometry, true)
})
