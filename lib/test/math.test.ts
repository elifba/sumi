import assert from "node:assert/strict"
import { test } from "node:test"
import { M } from "@roktas/sumi"
import * as math from "@roktas/sumi/math"
import * as G from "@roktas/sumi/geometry"

test("The math entry and Prelude share degree functions with exact quarter turns", () => {
  assert.equal(M, math)
  for (const turn of [-720, 0, 360]) {
    assert.equal(M.cos(turn), 1)
    assert.equal(M.sin(turn + 90), 1)
    assert.equal(M.cos(turn - 90), 0)
    assert.equal(M.sin(turn + 180), 0)
    assert.equal(M.tan(turn - 180), 0)
    assert.equal(M.cot(turn + 90), 0)
    assert.throws(() => M.tan(turn - 90), RangeError)
    assert.throws(() => M.cot(turn), RangeError)
  }
  assert.equal(M.radians(90), Math.PI / 2)
  assert.equal(M.degrees(-Math.PI), -180)
  assert.equal(M.degrees(M.radians(1e308)), 1e308)
  assert.equal(M.atan2(1, -1), 135)
  assert.equal(M.acot(0), 90)
  for (const [actual, expected] of [
    [M.asin(M.sin(-25)), -25],
    [M.acos(M.cos(120)), 120],
    [M.atan(M.tan(15)), 15],
    [M.acot(M.cot(145)), 145],
  ] as const)
    assert.ok(Math.abs(actual - expected) < 1e-12)
  assert.throws(() => M.atan2(0, 0), RangeError)
  assert.throws(() => M.asin(2), RangeError)
  assert.throws(() => M.acos(-2), RangeError)
  assert.throws(() => M.cos(Infinity), RangeError)
  assert.throws(() => M.sin(NaN), RangeError)
})

test("Periodic controls take the shortest turn across zero", () => {
  for (let d = 0; d < 360; d++) {
    assert.ok(M.sin(d + 180) === -M.sin(d))
    assert.ok(M.cos(d + 180) === -M.cos(d))
    assert.equal(M.sin(90 - d), M.cos(d))
  }
  assert.equal(M.turn(-1e-14, 0), 1e-14)
  assert.equal(M.lerpAngle(-1e308, 1e308, 0.5, { period: 1.5e308 }), 7.5e307)
  assert.equal(M.lerpAngle(350, 10, 0.5), 0)
  assert.equal(M.lerpAngle(175, 5, 0.5, { period: 180 }), 0)
  assert.equal(M.lerpAngle(0, 180, 0.5), 270)
  assert.equal(M.lerpAngle(10, 350, 2), 330)
  assert.throws(() => M.lerpAngle(0, 1, 1, { period: 0 }), RangeError)
  assert.equal(M.wrap(-360), 0)
  assert.equal(M.wrap(-15), 345)
  assert.equal(M.wrap(5.5, 2), 1.5)
  assert.equal(M.turn(350, 10), 20)
  assert.equal(M.turn(10, 350), -20)
  assert.equal(M.turn(0, 180), -180)
  assert.throws(() => M.wrap(20, 0), RangeError)
})

test("Steps preserve a physical interval and bound the output before allocation", () => {
  for (const start of [0, 0.1, 1, 5, 10, 50, 100])
    for (const step of [0.1, 0.2, 0.25, 0.5]) {
      for (let i = 1; i <= 10; i++) {
        const end = (Math.round(start * 100) + i * Math.round(step * 100)) / 100
        const marks = M.steps(start, end, step)
        assert.equal(marks.length, i + 1)
        assert.equal(marks.at(-1), end)
      }
    }
  assert.deepEqual(M.steps(10, 10.19, 0.1), [10, 10.1])
  assert.throws(() => M.steps(1, 1.2, 0.1, { limit: 2 }), RangeError)
  assert.deepEqual(M.steps(0, 0.3, 0.1), [0, 0.1, 0.2, 0.3])
  assert.deepEqual(M.steps(0, 22, 5), [0, 5, 10, 15, 20])
  assert.deepEqual(M.steps(3, 3, 1), [3])
  assert.throws(() => M.steps(0, 10, 1, { limit: 10 }), RangeError)
  assert.throws(() => M.steps(1, 0, 1), RangeError)
  assert.throws(() => M.steps(0, 1, 0), RangeError)
})

test("Decimal rounding, absolute tolerance and whole intervals have separate boundaries", () => {
  assert.equal(M.round(1.005, 2), 1.01)
  assert.equal(M.round(-1.005, 2), -1.01)
  assert.equal(M.round(-0.0001, 3), 0)
  assert.throws(() => M.round(0, 101), RangeError)
  assert.ok(M.equal(0.1 + 0.2, 0.3, 1e-15))
  assert.ok(M.zero(-0.01, 0.01))
  assert.ok(!M.equal(1000, 1000.1, 0.01))
  assert.throws(() => M.zero(0, -1), RangeError)
  assert.equal(M.count(0.3, 0.1), 3)
  assert.equal(M.count(0.29999999999999993, 0.1), 2)
  assert.equal(M.count(2 ** 52, 1), 2 ** 52)
  assert.equal(M.count(0, 1), 0)
  assert.throws(() => M.count(2 ** 53, 1), RangeError)
  assert.throws(() => M.count(1, 0), RangeError)
  assert.equal(M.snap(0.15, 0.1), 0.2)
  assert.equal(M.snap(-0.15, 0.1), -0.1)
  assert.equal(M.snap(-4, 2, 1), -3)
  assert.equal(M.snap(1.15, 0.1, 1), 1.2)
  assert.equal(M.snap(-10.05, 0.1, -10), -10)
  assert.equal(M.snap(1000.15, 0.1, 1000), 1000.2)
  assert.equal(M.snap(1.149999, 0.1, 1), 1.1)
  assert.throws(() => M.snap(1, -2), RangeError)
})

test("Controls can interpolate, reverse a scale and clamp independently", () => {
  assert.equal(M.lerp(-1e308, 1e308, 0.5), 0)
  assert.equal(M.remap(25, 100, 0, -10, 10), 5)
  assert.equal(M.remap(2, 0, 1, 0, 10), 20)
  assert.equal(M.clamp(20, 0, 10), 10)
  assert.throws(() => M.clamp(1, 2, 0), RangeError)
  assert.throws(() => M.remap(0, 1, 1, 2, 3), RangeError)
})

test("Point tools snap an offset grid and measure a finite line or its carrier", () => {
  const from = { x: 1, y: 1 },
    to = { x: 4, y: 5 }
  const line = { from, to }
  assert.deepEqual(G.snap({ x: 3.2, y: 4.9 }, { x: 3, y: 2 }, from), to)
  assert.deepEqual(G.round({ x: -1.005, y: 1.005 }, 2), { x: -1.01, y: 1.01 })
  assert.equal(G.distance(from, to), 5)
  assert.equal(G.distance(from, from), 0)
  assert.throws(() => G.distance(from, { x: Infinity, y: 1 }), RangeError)
  assert.deepEqual(G.midpoint(from, to), { x: 2.5, y: 3 })
  assert.deepEqual(G.lerp(from, to, 2), { x: 7, y: 9 })
  assert.equal(G.project(line, { x: 7, y: 9 }), 2)
  assert.deepEqual(G.closest(line, { x: 7, y: 9 }), to)
  assert.deepEqual(G.closest(line, { x: 6.5, y: 0 }), { x: 2.5, y: 3 })
  assert.throws(() => G.project({ from, to: from }, to), RangeError)
  assert.throws(() => G.project(line, { x: NaN, y: 0 }), RangeError)
})

test("Vector and public arc measurements use clockwise degrees", () => {
  const right = { x: 1, y: 0 },
    down = { x: 0, y: 1 }
  assert.equal(G.dot(right, down), 0)
  assert.equal(G.cross(right, down), 1)
  assert.equal(G.angle(right, down), 90)
  assert.equal(G.angle(down, right), -90)
  assert.throws(() => G.angle({ x: 0, y: 0 }, right), RangeError)
  const arc = G.arc(down, right, { kind: "arc", rx: 1, ry: 1, angle: 0, large: false, sweep: false })
  assert.ok(Math.abs(arc.start - 90) < 1e-12)
  assert.ok(Math.abs(arc.span + 90) < 1e-12)
})
