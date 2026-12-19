import { apply, identity, type Affine } from "./affine.js";
import type { Point, Rect } from "./index.js";

export type Bezier = Readonly<{ kind: "bezier"; first: Point; last: Point }>;
export type Arc = Readonly<{ kind: "arc"; rx: number; ry: number; angle: number; large: boolean; sweep: boolean }>;

function cubic(a: number, b: number, c: number, d: number, t: number): number {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
}

export function extrema(a: number, b: number, c: number, d: number): number[] {
  const scale = Math.max(Math.abs(b - a), Math.abs(c - b), Math.abs(d - c));
  if (!scale) return [];
  const r = (b - a) / scale;
  const middle = (c - b) / scale;
  const p = r - 2 * middle + (d - c) / scale;
  const q = 2 * (middle - r);
  const discriminant = q * q - 4 * p * r;
  if (discriminant <= 0) return [];
  // Recover the smaller root from the product to avoid cancellation near a quadratic.
  const delta = Math.sqrt(discriminant);
  const k = -(q + (q < 0 ? -delta : delta)) / 2;
  return (p === 0 ? [-r / q] : [k / p, r / k]).filter((t) => t > 0 && t < 1);
}

function range(a: number, b: number, c: number, d: number): [number, number] {
  const values = [a, d];
  for (const t of extrema(a, b, c, d)) values.push(cubic(a, b, c, d, t));
  return [Math.min(...values), Math.max(...values)];
}

export function arcGeometry(
  from: Point,
  to: Point,
  { rx, ry, angle, large, sweep }: Arc,
  map: Affine = identity,
): Readonly<{ start: number; span: number; center: Point; u: Point; v: Point; p: Point; q: Point }> {
  if (!(rx > 0 && ry > 0) || (from.x === to.x && from.y === to.y)) throw new RangeError("Invalid arc.");
  // Convert the endpoint form to a unit circle in the ellipse's rotated frame.
  const phi = ((angle % 360) * Math.PI) / 180,
    cos = Math.cos(phi),
    sin = Math.sin(phi);
  const dx = (from.x - to.x) / 2,
    dy = (from.y - to.y) / 2;
  let x = (cos * dx + sin * dy) / rx,
    y = (cos * dy - sin * dx) / ry;
  const radius = Math.hypot(x, y);
  const scale = Math.max(1, radius);
  x /= scale;
  y /= scale;
  rx *= scale;
  ry *= scale;
  const k = radius >= 1 ? 0 : ((large === sweep ? -1 : 1) * Math.sqrt(1 - radius * radius)) / radius;
  const cx = k * y,
    cy = -k * x;
  const start = Math.atan2(y - cy, x - cx);
  const minor = 2 * Math.asin(Math.min(1, radius));
  const span = (sweep ? 1 : -1) * (large ? 2 * Math.PI - minor : minor);
  const [a, b, c, d] = map;
  const u = { x: rx * (a * cos + c * sin), y: rx * (b * cos + d * sin) };
  const v = { x: ry * (c * cos - a * sin), y: ry * (d * cos - b * sin) };
  const p = apply(map, from),
    q = apply(map, to);
  const center = { x: (p.x + q.x) / 2 + u.x * cx + v.x * cy, y: (p.y + q.y) / 2 + u.y * cx + v.y * cy };
  if (![span, center.x, center.y, u.x, u.y, v.x, v.y].every(Number.isFinite)) throw new RangeError("Invalid arc.");
  return { start, span, center, u, v, p, q };
}

function arcBounds(from: Point, to: Point, arc: Arc, map: Affine): Rect {
  const { start, span, center, u, v, p, q } = arcGeometry(from, to, arc, map);
  function axis(key: "x" | "y"): [number, number] {
    const peak = Math.atan2(v[key], u[key]);
    const values = [p[key], q[key]];
    for (const t of [peak, peak + Math.PI]) {
      const turn = 2 * Math.PI;
      const offset = (((arc.sweep ? t - start : start - t) % turn) + turn) % turn;
      if (offset <= Math.abs(span)) values.push(center[key] + u[key] * Math.cos(t) + v[key] * Math.sin(t));
    }
    return [Math.min(...values), Math.max(...values)];
  }
  const [left, right] = axis("x");
  const [top, bottom] = axis("y");
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function curveBounds(from: Point, to: Point, curve: Bezier | Arc, map: Affine = identity): Rect {
  if (curve.kind === "arc") return arcBounds(from, to, curve, map);
  from = apply(map, from);
  to = apply(map, to);
  const first = apply(map, curve.first),
    last = apply(map, curve.last);
  if (![from, first, last, to].every(finite)) throw new RangeError("Invalid curve coordinate.");
  const [x, right] = range(from.x, first.x, last.x, to.x);
  const [y, bottom] = range(from.y, first.y, last.y, to.y);
  return { x, y, width: right - x, height: bottom - y };
}

function finite(point: Point): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

export function curvePoint(from: Point, to: Point, curve: Bezier | Arc, t: number): Point {
  if (!Number.isFinite(t) || t < 0 || t > 1) throw new RangeError("Expected a curve parameter from 0 to 1.");
  if (curve.kind === "bezier") {
    const { first, last } = curve;
    if (![from, first, last, to].every(finite)) throw new RangeError("Invalid curve coordinate.");
    return { x: cubic(from.x, first.x, last.x, to.x, t), y: cubic(from.y, first.y, last.y, to.y, t) };
  }
  const { start, span, u, v } = arcGeometry(from, to, curve);
  if (t === 0 || t === 1) return t === 0 ? from : to;
  const half = (span * t) / 2;
  const dx = -2 * Math.sin(start + half) * Math.sin(half);
  const dy = 2 * Math.cos(start + half) * Math.sin(half);
  return {
    x: from.x + u.x * dx + v.x * dy,
    y: from.y + u.y * dx + v.y * dy,
  };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

type Trace = { tolerance: number; append: (to: Point) => boolean };

// The curve lies in the ellipse with the chord endpoints as foci and the upper length as major axis.
function fits(lower: number, upper: number, error: number, trace?: Trace): boolean {
  const gap = upper - lower;
  return trace ? gap <= error && gap * (upper + lower) <= trace.tolerance ** 2 : gap <= 2 * error;
}

// Split the error allowance equally. Each chord is a lower bound, and the control polygon is an upper bound.
function cubicLength(
  a: Point,
  b: Point,
  c: Point,
  d: Point,
  error: number,
  depth: number,
  trace?: Trace,
): number | null {
  const lower = distance(a, d);
  const upper = distance(a, b) + distance(b, c) + distance(c, d);
  if (!Number.isFinite(upper)) return null;
  if (fits(lower, upper, error, trace)) {
    if (trace && !trace.append(d)) return null;
    return lower + (upper - lower) / 2;
  }
  if (!depth) return null;
  const ab = midpoint(a, b),
    bc = midpoint(b, c),
    cd = midpoint(c, d);
  const first = midpoint(ab, bc),
    last = midpoint(bc, cd),
    half = midpoint(first, last);
  const left = cubicLength(a, ab, first, half, error / 2, depth - 1, trace);
  if (left === null) return null;
  const right = cubicLength(half, last, cd, d, error / 2, depth - 1, trace);
  return right === null ? null : left + right;
}

export function curveLength(
  from: Point,
  to: Point,
  curve: Bezier | Arc,
  tolerance = 0.001,
  map: Affine = identity,
): number | null {
  return measure(from, to, curve, tolerance, map);
}

export function traceCurve(
  line: { from: Point; to: Point },
  curve: Bezier | Arc,
  map: Affine,
  tolerance: number,
  append: (to: Point) => boolean,
): boolean {
  const origin = apply(map, line.from);
  return (
    measure(line.from, line.to, curve, tolerance, map, {
      tolerance,
      append: ({ x, y }) => append({ x: origin.x + x, y: origin.y + y }),
    }) !== null
  );
}

function measure(
  from: Point,
  to: Point,
  curve: Bezier | Arc,
  tolerance: number,
  map: Affine,
  trace?: Trace,
): number | null {
  if (!Number.isFinite(tolerance) || tolerance <= 0) throw new RangeError("Expected a positive length tolerance.");
  if (!map.every(Number.isFinite)) throw new RangeError("Invalid transformation.");
  const depth = 16;
  if (curve.kind === "bezier") {
    const linear: Affine = [map[0], map[1], map[2], map[3], 0, 0];
    const relative = (point: Point) => apply(linear, { x: point.x - from.x, y: point.y - from.y });
    if (![from, curve.first, curve.last, to].every(finite)) throw new RangeError("Invalid curve coordinate.");
    return cubicLength(
      { x: 0, y: 0 },
      relative(curve.first),
      relative(curve.last),
      relative(to),
      tolerance,
      depth,
      trace,
    );
  }
  const { start, span, u, v } = arcGeometry(from, to, curve, map);
  return arcLength(start, span, u, v, tolerance, trace);
}

export function arcLength(
  start: number,
  span: number,
  u: Point,
  v: Point,
  tolerance: number,
  trace?: Trace,
): number | null {
  function speed(angle: number): number {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    return Math.hypot(v.x * c - u.x * s, v.y * c - u.y * s);
  }
  // For a short elliptical arc the endpoint tangents enclose the curve.
  function lengthAt(a: number, delta: number, error: number, remaining: number): number | null {
    const half = delta / 2;
    if (Math.abs(delta) <= Math.PI / 2) {
      const lower = 2 * Math.abs(Math.sin(half)) * speed(a + half);
      const upper = Math.abs(Math.tan(half)) * (speed(a) + speed(a + delta));
      if (fits(lower, upper, error, trace)) {
        if (trace) {
          const angle = (a - start + delta) / 2;
          const x = -2 * Math.sin(start + angle) * Math.sin(angle),
            y = 2 * Math.cos(start + angle) * Math.sin(angle);
          if (!trace.append({ x: u.x * x + v.x * y, y: u.y * x + v.y * y })) return null;
        }
        return lower + (upper - lower) / 2;
      }
    }
    if (!remaining) return null;
    const left = lengthAt(a, half, error / 2, remaining - 1);
    if (left === null) return null;
    const right = lengthAt(a + half, half, error / 2, remaining - 1);
    return right === null ? null : left + right;
  }
  return lengthAt(start, span, tolerance, 16);
}
