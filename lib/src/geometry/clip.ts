import { identity } from "./affine.js";
import { arcLength, curveLength, curvePoint, extrema, traceCurve, type Bezier } from "./curve.js";
import type { Line, Point, Rect } from "./linear.js";

type EllipticArc = { center: Point; u: Point; v: Point; start: number; span: number };
type Span = { start: number; end: number; visible: boolean };
type Append = (point: Point) => boolean;

function intervals(cuts: number[], at: (t: number) => Point, box: Rect): Span[] {
  const result: Span[] = [];
  let start = 0;
  for (const end of cuts.toSorted((a, b) => a - b)) {
    if (end <= start || end > 1) continue;
    const { x, y } = at((start + end) / 2);
    const visible = x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
    const last = result.at(-1);
    if (last && last.visible === visible) last.end = end;
    else result.push({ start, end, visible });
    start = end;
  }
  return result;
}

export function clipBezier({ from, to }: Line, curve: Bezier, box: Rect, error: number) {
  const { first, last } = curve;
  const at = (t: number) => curvePoint(from, to, curve, t);
  const cuts = [1];
  for (const axis of ["x", "y"] as const) {
    const low = box[axis],
      high = low + (axis === "x" ? box.width : box.height);
    const turns = extrema(from[axis], first[axis], last[axis], to[axis]).toSorted((a, b) => a - b);
    let start = 0;
    // Each monotone interval crosses a given side at most once.
    for (const end of [...turns, 1]) {
      const a = at(start)[axis],
        b = at(end)[axis];
      cuts.push(end);
      for (const boundary of [low, high]) {
        if (boundary <= Math.min(a, b) || boundary >= Math.max(a, b)) continue;
        let left = start,
          right = end;
        for (let i = 0; i < 56; i++) {
          const mid = (left + right) / 2;
          if (mid === left || mid === right) break;
          const value = at(mid)[axis];
          if (a < b ? value < boundary : value > boundary) left = mid;
          else right = mid;
        }
        cuts.push((left + right) / 2);
      }
      start = end;
    }
  }
  function control(p: Point, t: number, step: number): Point {
    const u = 1 - t;
    const value = (k: "x" | "y") =>
      p[k] + step * (u * u * (first[k] - from[k]) + 2 * u * t * (last[k] - first[k]) + t * t * (to[k] - last[k]));
    return { x: value("x"), y: value("y") };
  }
  const spans = intervals(cuts, at, box);
  return spans.map(({ start, end, visible }) => {
    const a = at(start),
      b = at(end);
    const piece: Bezier = { kind: "bezier", first: control(a, start, end - start), last: control(b, end, start - end) };
    return {
      from: a,
      to: b,
      visible,
      length: curveLength(a, b, piece, error / spans.length),
      trace: (tolerance: number, append: Append) => traceCurve({ from: a, to: b }, piece, identity, tolerance, append),
    };
  });
}

export function arcIntervals({ center, u, v, start, span }: EllipticArc, box: Rect): Span[] {
  const cuts = [1];
  const turn = 2 * Math.PI;
  for (const axis of ["x", "y"] as const) {
    const peak = Math.atan2(v[axis], u[axis]);
    const radius = Math.hypot(u[axis], v[axis]);
    if (!radius) continue;
    const low = box[axis],
      high = low + (axis === "x" ? box.width : box.height);
    for (const boundary of [low, high]) {
      const offset = (boundary - center[axis]) / radius;
      if (Math.abs(offset) > 1) continue;
      const angle = Math.acos(offset);
      for (const root of [peak - angle, peak + angle]) {
        const delta = ((root - start) * Math.sign(span)) % turn;
        const t = (delta < 0 ? delta + turn : delta) / Math.abs(span);
        if (t > 8 * Number.EPSILON && t < 1 - 8 * Number.EPSILON) cuts.push(t);
      }
    }
  }
  return intervals(cuts, (t) => position(center, u, v, start + span * t), box);
}

function position(center: Point, u: Point, v: Point, angle: number): Point {
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  return { x: center.x + u.x * cos + v.x * sin, y: center.y + u.y * cos + v.y * sin };
}

export function clipArc(line: Line, arc: EllipticArc, box: Rect, error: number) {
  const { center, u, v, start, span } = arc;
  const spans = arcIntervals(arc, box);
  return spans.map(({ start: a, end: b, visible }) => {
    const from = a === 0 ? line.from : position(center, u, v, start + span * a),
      to = b === 1 ? line.to : position(center, u, v, start + span * b);
    const angle = start + span * a,
      delta = span * (b - a);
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
    };
  });
}
