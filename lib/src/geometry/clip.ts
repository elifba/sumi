import { identity } from "./affine.js"
import {
  arcExtrema,
  arcLength,
  arcPoint,
  curveLength,
  curvePoint,
  extrema,
  traceCurve,
  type ArcFrame,
  type Bezier,
} from "./curve.js"
import type { Line, Point, Rect } from "./linear.js"

type Span = { start: number; end: number; visible: boolean }
type Append = (point: Point) => boolean

function intervals(cuts: number[], at: (t: number) => Point, box: Rect): Span[] {
  const result: Span[] = []
  let start = 0
  for (const end of cuts.toSorted((a, b) => a - b)) {
    if (end <= start || end > 1) continue
    const { x, y } = at((start + end) / 2)
    const visible = x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height
    const last = result.at(-1)
    if (last && last.visible === visible) last.end = end
    else result.push({ start, end, visible })
    start = end
  }
  return result
}

function clip(at: (t: number) => Point, turning: (axis: "x" | "y") => number[], box: Rect) {
  const cuts = [1]
  for (const axis of ["x", "y"] as const) {
    const low = box[axis],
      high = low + (axis === "x" ? box.width : box.height)
    const turns = turning(axis).toSorted((a, b) => a - b)
    let start = 0
    // Each monotone interval crosses a given side at most once.
    for (const end of [...turns, 1]) {
      const a = at(start)[axis],
        b = at(end)[axis]
      cuts.push(end)
      for (const boundary of [low, high]) {
        if (boundary <= Math.min(a, b) || boundary >= Math.max(a, b)) continue
        let left = start,
          right = end
        for (let i = 0; i < 56; i++) {
          const mid = (left + right) / 2
          if (mid === left || mid === right) break
          const value = at(mid)[axis]
          if (a < b ? value < boundary : value > boundary) left = mid
          else right = mid
        }
        cuts.push((left + right) / 2)
      }
      start = end
    }
  }
  return intervals(cuts, at, box)
}

export function clipBezier({ from, to }: Line, curve: Bezier, box: Rect, error: number) {
  const { first, last } = curve
  const at = (t: number) => curvePoint(from, to, curve, t)
  function control(p: Point, t: number, step: number): Point {
    const u = 1 - t
    const value = (k: "x" | "y") =>
      p[k] + step * (u * u * (first[k] - from[k]) + 2 * u * t * (last[k] - first[k]) + t * t * (to[k] - last[k]))
    return { x: value("x"), y: value("y") }
  }
  const spans = clip(at, (axis) => extrema(from[axis], first[axis], last[axis], to[axis]), box)
  return spans.map(({ start, end, visible }) => {
    const a = at(start),
      b = at(end)
    const piece: Bezier = { kind: "bezier", first: control(a, start, end - start), last: control(b, end, start - end) }
    return {
      from: a,
      to: b,
      visible,
      length: curveLength(a, b, piece, error / spans.length),
      trace: (tolerance: number, append: Append) => traceCurve({ from: a, to: b }, piece, identity, tolerance, append),
    }
  })
}

export function arcIntervals(line: Line, frame: ArcFrame, box: Rect): Span[] {
  const at = (t: number) => (t === 0 ? line.from : t === 1 ? line.to : arcPoint(line.from, frame, t))
  return clip(at, (axis) => arcExtrema(frame, axis), box)
}

export function clipArc(line: Line, arc: ArcFrame, box: Rect, error: number) {
  const { u, v, start, span } = arc
  const spans = arcIntervals(line, arc, box)
  return spans.map(({ start: a, end: b, visible }) => {
    const from = a === 0 ? line.from : arcPoint(line.from, arc, a),
      to = b === 1 ? line.to : arcPoint(line.from, arc, b)
    const angle = start + span * a,
      delta = span * (b - a)
    return {
      from,
      to,
      visible,
      length: arcLength(angle, delta, u, v, error / spans.length),
      trace: (tolerance: number, append: Append) =>
        arcLength(angle, delta, u, v, tolerance, {
          tolerance,
          append: (p) => append({ x: from.x + p.x, y: from.y + p.y }),
        }) !== null,
    }
  })
}
