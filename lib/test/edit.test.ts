/* oxlint-disable unicorn/no-array-reverse -- G.Path.reverse() returns an immutable path. */
import assert from "node:assert/strict"
import { test } from "node:test"
import { G, M, Path, Scene, SVG, renderSVG, place } from "@elifba/sumi"
import { element } from "@elifba/sumi/core"

const p = (x: number, y: number) => ({ x, y })
const start = p(0, 20),
  end = p(20, 20)
const arch = G.path(start).cubic(p(0, 0), p(20, 0), end)
const arc = { rx: 5, ry: 5, angle: 0, large: false, sweep: true }
function near(a: G.Point, b: G.Point, tolerance = 1e-10) {
  assert.ok(G.distance(a, b) < tolerance, JSON.stringify({ a, b }))
}

test("A crown stays selected across edits without an index or a change to the original curve", () => {
  const pin = arch.top()
  assert.deepEqual(pin.point, p(10, 5))
  assert.deepEqual(pin.normal(3), { from: p(10, 5), to: p(10, 8) })
  assert.deepEqual(pin.tangent(6).to, p(16, 5))
  const { path, node } = arch.insert(pin, { select: true })
  assert.deepEqual(node, { point: p(10, 5), in: p(5, 5), out: p(15, 5) })
  const raised = path.move(node, p(10, 3))
  assert.deepEqual(raised.node(node), { point: p(10, 3), in: p(5, 3), out: p(15, 3) })
  assert.deepEqual(raised.node(0).out, p(0, 10))
  assert.deepEqual(raised.node(2).in, p(20, 10))
  assert.equal(raised.bounds().y, 3)
  assert.equal(arch.nodeCount, 2)
  assert.equal(path.bounds().y, 5)
  assert.deepEqual(arch.node(0).out, p(0, 0))
  const moved = raised.insert({ edge: 0, t: 0.7 }).reverse().move(node, p(10, 1))
  assert.deepEqual(moved.node(node).out, p(8.5, 1))
  assert.throws(() => raised.insert(pin), RangeError)
  assert.throws(() => raised.remove(node).node(node), RangeError)
  assert.throws(() => raised.node(G.path(start).node(0)), RangeError)
  assert.equal(arch.insert({ t: 0 }), arch)
  assert.equal(arch.insert({ t: 1 }, { select: true }).node.point.x, 20)
  assert.deepEqual(raised.remove(0).edge(0), raised.edge(1))
  assert.deepEqual(raised.remove(2).edge(0), raised.edge(0))
  assert.ok(Object.isFrozen(node) && Object.isFrozen(node.point) && Object.isFrozen(node.in))
  for (const [mode, expected] of [
    ["cusp", p(5, 3)],
    ["smooth", p(10, -2)],
    ["symmetric", p(10, 0)],
  ] as const) {
    const changed = raised.control(node, "out", p(10, 6), { mode })
    assert.deepEqual(changed.node(node).in, expected)
  }
  const corner = raised.control(node, "out", p(10, 6))
  assert.deepEqual(corner.smooth(node).node(node).in, p(10, -2))
  assert.deepEqual(corner.symmetric(node).node(node).in, p(10, 0))
  assert.throws(() => raised.control(node, "in", p(10, 3), { mode: "smooth" }), RangeError)
  assert.throws(() => raised.smooth(0), RangeError)
  assert.throws(() => raised.control(0, "in", p(1, 1)), RangeError)
})

test("Pulling a cubic fixes its endpoints but can move the extreme to a different parameter", () => {
  const c = G.path(p(0, 0)).cubic(p(1, -1), p(5, 4), p(8, 10))
  const top = c.top(),
    goal = place.Y(top.point, -2)
  const bent = c.pull(top, goal)
  near(bent.at({ t: top.t }).point, goal)
  assert.equal(bent.nodeCount, 2)
  assert.ok(bent.top().point.y < goal.y - 0.2)
  const { path, node } = c.insert(top, { select: true })
  const raised = path.move(node, goal)
  assert.ok(M.equal(raised.bounds().y, goal.y, 1e-12))
  assert.deepEqual(raised.node(0).point, c.node(0).point)
  assert.deepEqual(raised.node(2).point, c.node(1).point)
})

test("Distance and parameter are distinct. A row includes an aligned end exactly once", () => {
  const length = arch.length()
  assert.ok(length !== null && M.equal(length, 40, 0.001))
  assert.equal(arch.at({ distance: length }).t, 1)
  assert.equal(arch.insert({ distance: 40 }), arch)
  const extended = arch.line(p(100, 30))
  for (const distance of [40, length]) {
    const join = extended.at({ distance })
    assert.deepEqual([join.edge, join.t], [1, 0])
    assert.equal(extended.insert(join), extended)
  }
  assert.equal(G.path(p(0, 0)).line(p(4.9999, 0)).along({ step: 5 }).length, 1)
  const marks = arch.along({ step: 5 })
  assert.equal(marks.length, 9)
  assert.equal(marks.at(-1)?.t, 1)
  marks.forEach(({ t }, i) => assert.ok(M.equal(60 * (t - t * t + (2 * t ** 3) / 3), i * 5, 0.001)))
  near(arch.at({ distance: 10 }).point, arch.at({ fraction: 0.25 }).point, 0.001)
  assert.ok(arch.at({ distance: 10 }).t < 0.25)
  assert.equal(arch.ticks({ step: 5, length: 3 }).length, 9)
  assert.throws(() => arch.along({ step: 0.001 }), RangeError)
  assert.throws(() => arch.at({ fraction: 1.1 }), RangeError)
  assert.throws(() => arch.at({ t: 0.3, distance: 5 }), TypeError)
  assert.throws(() => arch.at({ distance: -0.1 }), RangeError)
  assert.equal(arch.length(1e-16), null)
  const tree = G.path(start).line(start).line(end).line(end)
  assert.equal(tree.at({ distance: 0 }).edge, 1)
  assert.equal(tree.at({ fraction: 1 }).edge, 1)
  assert.throws(() => tree.at({ t: 0.5 }), RangeError)
  assert.throws(() => tree.at({ edge: 0, t: 0.5 }).normal(1), RangeError)
  const stationary = G.path(start).cubic(start, end, end)
  for (const t of [0, 1]) assert.equal(stationary.at({ t }).tangent(1).to.y, 20)
})

test("Rotation preserves a cusp, a stationary inflection and a flat extreme", () => {
  const origin = p(0, 0)
  const cusp = G.path(origin).cubic(p(10, 10), p(0, 10), p(10, 0))
  const inflection = G.path(origin).cubic(p(1, 0), p(-1, 0), p(3, 0))
  const side = G.path(origin).line(p(10, 0))
  const square = side.line(p(10, 10)).line(p(0, 10)).close()
  for (let degree = 1; degree < 90; degree++) {
    const map = G.rotate(degree)
    const pin = cusp.transform(map).at({ t: 0.5 })
    assert.throws(() => pin.tangent(1), RangeError)
    assert.throws(() => pin.normal(1), RangeError)
    const tangent = inflection
      .transform(map)
      .at({ t: 1 / 3 })
      .tangent(1)
    assert.ok(M.equal(G.polar(tangent).angle, degree, 1e-9))
    const roundtrip = square.transform(map).transform(G.rotate(-degree))
    for (const key of ["top", "bottom", "left", "right"] as const) assert.throws(() => roundtrip[key](), RangeError)
  }
  assert.throws(() => side.transform(G.rotate(72)).transform(G.rotate(-72)).top(), RangeError)
  const distant = G.path(p(0, 1000)).line(p(1, 1000))
  assert.throws(() => distant.transform(G.rotate(1)).transform(G.rotate(-1)).top(), RangeError)
  assert.equal(G.path(origin).line(p(10, -1e-10)).top().t, 1)
  assert.equal(
    G.path(p(0, 1e15))
      .line(p(10, 1e15 - 1))
      .top().t,
    1,
  )
})

test("Nearly straight arcs keep their nearest location even with a distant center", () => {
  for (const r of [1e10, 1e15, 1e18]) {
    const path = G.path(p(0, 0)).arc(p(10, 0), { ...arc, rx: r, ry: r })
    const hits = path.nearest(p(5, 1))
    assert.ok(hits?.length === 1 && hits[0])
    assert.ok(M.equal(hits[0].t, 0.5, 1e-10))
    const height = 25 / (r + Math.sqrt(r * r - 25))
    assert.ok(M.equal(path.bounds().height / height, 1, 1e-12))
    assert.ok(M.equal(hits[0].point.y / height, -1, 1e-12))
    assert.ok(M.equal(path.reverse().bounds().height / height, 1, 1e-12))
  }
})

test("Repeated marks follow arc length through nonuniform curves and across edges", () => {
  const wave = G.path(p(0, 0))
    .cubic(p(10, 30), p(20, -30), p(30, 0))
    .cubic(p(40, 30), p(50, -30), p(60, 0))
    .cubic(p(70, 30), p(80, -30), p(90, 0))
  const ellipse = { ...arc, rx: 20, ry: 10, angle: 25 }
  const oval = G.path(p(20, 0)).arc(p(-20, 0), ellipse).arc(p(20, 0), ellipse)
  for (const [path, count] of [
    [wave, 718],
    [oval, 601],
  ] as const) {
    const marks = path.along({ step: 0.2 })
    assert.equal(marks.length, count)
    for (const [i, mark] of marks.entries()) {
      if (i % 37 !== 1) continue
      const [prefix] = path.split(mark)
      const length = prefix.length(0.0001)
      assert.ok(length !== null && M.equal(length, i * 0.2, 0.001))
    }
  }
  const slow = G.path(p(0, 0)).cubic(p(0, 0), p(0, 0), p(8, 0))
  for (const [i, pin] of slow.along({ step: 0.25 }).entries()) assert.ok(M.equal(pin.point.x, i * 0.25, 0.001))
  const shifted = wave.transform(G.translate(1e14, 1e14))
  assert.equal(shifted.at({ fraction: 0.1 }).t, wave.at({ fraction: 0.1 }).t)
})

test("Subdivision preserves quadratic, cubic and corrected elliptic arcs in both directions", () => {
  const q = G.path(start).quadratic(p(10, 0), end)
  const a = G.path(start).arc(end, arc)
  for (const source of [arch, q, a]) {
    const [rise, fall] = source.split({ t: 0.4 })
    const joined = rise.join(fall)
    for (const t of [0, 0.15, 0.4, 0.7, 1]) {
      const target = source.at({ t }).point
      const part = t <= 0.4 ? { edge: 0, t: t / 0.4 } : { edge: 1, t: (t - 0.4) / 0.6 }
      near(joined.at(part).point, target)
      near(source.reverse().at({ t: 1 - t }).point, target)
    }
    assert.throws(() => joined.node(rise.node(0)), RangeError)
    assert.throws(() => rise.join(source), RangeError)
    assert.equal(joined.edge(0).curve?.kind, source.edge(0).curve?.kind)
  }
  assert.deepEqual(q.control(0, "out", p(1, 2)).node(1).in, p(1, 2))
  assert.deepEqual(q.move(1, p(12, 5)).node(1).in, p(10, 0))
  near(q.pull({ t: 0.5 }, p(8, 8)).at({ t: 0.5 }).point, p(8, 8))
  assert.throws(() => a.move(1, start), RangeError)
  assert.throws(() => q.line(p(9, 8)).remove(1), RangeError)
})

test("Closing, rotating the seam and reopening preserve both controls and distinct interior nodes", () => {
  const loop = arch.cubic(p(20, 40), p(0, 40), start).close()
  assert.equal(loop.edgeCount, 2)
  assert.deepEqual(loop.node(0), { point: start, in: p(0, 40), out: p(0, 0) })
  const moved = loop.move(0, p(-1, 20))
  assert.deepEqual(moved.node(0).in, p(-1, 40))
  assert.deepEqual(moved.node(0).out, p(-1, 0))
  const open = moved.open(1)
  assert.equal(open.nodeCount, 3)
  assert.deepEqual(open.close().edge(0), moved.edge(1))
  assert.deepEqual(loop.reverse().reverse().edge(1), loop.edge(1))
  assert.throws(() => loop.line(end), RangeError)
  const triangle = G.path(p(0, 0)).line(p(4, 0)).line(p(4, 3)).close()
  assert.equal(triangle.along({ step: 3, limit: 4 }).length, 4)
  assert.deepEqual(triangle.insert({ edge: 2, t: 0.5 }).node(3).point, p(2, 1.5))
  assert.deepEqual(triangle.remove(0).node(0).point, p(4, 0))
  const curve = triangle.replace(0, { kind: "cubic", first: p(0, 1), last: p(4, 1) })
  assert.deepEqual(curve.edge(1), triangle.edge(1))
  assert.deepEqual(curve.transform(G.translate(1, 2), { nodes: [0] }).node(0).out, p(1, 3))
})

test("Nearest returns every branch and distinguishes a whole arc of minimizers", () => {
  const cross = G.path(p(0, 0)).line(p(2, 2)).line(p(0, 2)).line(p(2, 0))
  const hits = cross.nearest(p(1, 1))
  assert.deepEqual(
    hits?.map((h) => h.edge),
    [0, 2],
  )
  assert.deepEqual(
    cross.nearest(p(2, 2))?.map((h) => h.t),
    [1, 0],
  )
  assert.throws(() => cross.bottom(), RangeError)
  const crossing = G.path(p(90, -90)).cubic(p(-70, 130), p(-70, -130), p(90, 90))
  const offset = 1e15
  const far = G.path(p(offset, 0))
    .line(p(offset + 1, 0))
    .line(p(offset + 1, 20))
  assert.deepEqual(
    far.nearest(p(offset, 0))?.map((q) => q.edge),
    [0],
  )
  assert.deepEqual(
    crossing.nearest(p(0, 0))?.map((q) => M.round(q.t, 10)),
    [0.25, 0.75],
  )
  const cusp = G.path(p(0, 0)).cubic(p(10, 10), p(0, 10), p(10, 0))
  assert.throws(() => cusp.at({ t: 0.5 }).tangent(1), RangeError)
  const half = G.path(p(5, 0)).arc(p(-5, 0), arc)
  const quarter = G.path(p(5, 0)).arc(p(0, 5), arc)
  assert.equal(quarter.nearest(p(0, 0)), null)
  assert.equal(quarter.transform(G.scale(1.1)).nearest(p(0, 0)), null)
  assert.deepEqual(
    quarter.nearest(p(5, -1))?.map((q) => q.t),
    [0],
  )
  assert.equal(quarter.right().t, 0)
  assert.equal(quarter.bottom().t, 1)
  assert.equal(half.nearest(p(0, 0)), null)
  assert.ok(M.equal(half.nearest(p(3, 3))?.[0]?.t ?? 0, 0.25, 1e-12))
  assert.equal(
    half
      .arc(p(5, 0), arc)
      .close()
      .along({ step: Math.PI * 2.5 }).length,
    4,
  )
  const [pin] = arch.nearest(p(10, 0)) ?? []
  assert.ok(pin)
  near(pin.point, p(10, 5))
  const diagonal = G.path(p(12, 3)).line(p(10, 5))
  assert.deepEqual(G.contact(diagonal.at({ t: 1 }), arch.top()), { angle: 45, distance: 0, turn: -135 })
})

test("A control preview uses local smoothness and preserves the original Scene", () => {
  const { path, node } = arch.insert(arch.top(), { select: true })
  const map = G.compose(G.translate(4, 50), G.scale(2, -1))
  const scene = Scene(SVG({ size: 100, children: Path({ id: "test", d: path, transform: map }) }))
  const preview = scene.inspectPath({
    op: "control",
    stableKey: "#test",
    node: 1,
    side: "out",
    mode: "smooth",
    by: p(2, -4),
  })
  const direct = path.control(node, "out", p(16, 9), { mode: "smooth" }).transform(map)
  assert.equal(preview.op, "control")
  assert.deepEqual(preview.edges, [direct.edge(0), direct.edge(1)])
  assert.deepEqual(scene.path("#test", { space: "local" }).node(1), node)
})

test("A single compound SVG path retains full-precision quadratic and reflected controls in the live Scene", () => {
  const outer = arch.close(),
    hole = G.path(p(5, 14)).quadratic(p(10, 9.123456), p(15, 14)).close()
  const input = SVG({
    size: 40,
    children: [
      Path({ id: "pair", d: [outer, hole], "fill-rule": "evenodd" }),
      element("path", { id: "s", d: "M1 1 q2 3 6 0 t6 0 c1 2 3 4 5 6 s2 2 3 3" }),
      element("path", { id: "empty", d: "M1 2 M3 4 L5 6" }),
    ],
  })
  const tree = renderSVG(input),
    scene = Scene(tree),
    before = scene.snapshot()
  assert.match(tree.svg, /M 0 20 C 0 0 20 0 20 20 Z M 5 14 Q 10 9.1235 15 14 Z/)
  assert.throws(() => scene.path("#pair"), RangeError)
  assert.deepEqual(scene.path("#pair", { subpath: 1 }).node(0).out, p(10, 9.123456))
  const mixed = scene.path("#s")
  assert.deepEqual(mixed.node(1).out, p(11, -2))
  assert.deepEqual(mixed.node(3).out, p(20, 9))
  assert.deepEqual(mixed.control(0, "out", p(1, 3)).node(1).out, p(11, -2))
  assert.equal(scene.path("#empty", { subpath: 0 }).length(), 0)
  assert.deepEqual(before, scene.snapshot())
  assert.throws(() => Path({ d: [] }), TypeError)
  assert.equal(renderSVG(input).svg, tree.svg)
})

test("Correspondence uses a live definition, including a reflected and skewed elliptical arc", () => {
  const map: G.Affine = [-2, 0.3, 0.2, 1, 55, 10]
  const contour = G.path(p(1, 2)).arc(p(9, 6), { ...arc, rx: 9, ry: 4, angle: 23 })
  const root = SVG({
    size: 100,
    children: [
      Path({ id: "bend", d: contour }),
      element("use", { id: "copy", href: "#bend", transform: map }),
      element("use", { id: "flat", href: "#bend", transform: "scale(0 1)" }),
    ],
  })
  const scene = Scene(root),
    path = scene.path("#bend"),
    copy = scene.path("#copy/#bend")
  for (const t of [0, 0.15, 0.5, 0.75, 1]) {
    const pin = path.at({ t })
    near(copy.at({ corresponding: pin }).point, G.apply(map, pin.point))
  }
  const pin = path.at({ t: 0.4 })
  assert.throws(() => Scene(root).path("#bend").at({ corresponding: pin }), RangeError)
  assert.throws(() => copy.reverse().at({ corresponding: pin }), RangeError)
  assert.throws(() => scene.path("#flat/#bend"), RangeError)
  near(scene.path("#flat/#bend", { space: "local" }).at({ corresponding: pin }).point, pin.point)
})

test("Distant flat edges tolerate round-trip rotation without spurious ambiguity", () => {
  const base = G.path({ x: 1000, y: 0 }).line({ x: 1000, y: 10 }).line({ x: 1010, y: 10 })
  for (const angle of [17, 45, 73, 137]) {
    const roundtrip = base.transform(G.rotate(angle)).transform(G.rotate(-angle))
    assert.throws(() => roundtrip.left(), RangeError)
    assert.throws(() => roundtrip.bottom(), RangeError)
    assert.ok(Math.abs(roundtrip.top().point.y) < 1e-12)
  }
})
