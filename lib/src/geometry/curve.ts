import { apply, identity, type Affine } from "./affine.js";
import type { Point, Rect } from "./index.js";

type Bezier = { kind: "bezier"; first: Point; last: Point };
type Arc = { kind: "arc"; rx: number; ry: number; angle: number; large: boolean; sweep: boolean };

function range(a: number, b: number, c: number, d: number): [number, number] {
  const values = [a, d];
  const scale = Math.max(Math.abs(b - a), Math.abs(c - b), Math.abs(d - c));
  if (!scale) return [a, a];
  const r = (b - a) / scale;
  const middle = (c - b) / scale;
  const p = r - 2 * middle + (d - c) / scale;
  const q = 2 * (middle - r);
  const discriminant = q * q - 4 * p * r;
  if (discriminant <= 0) return [Math.min(a, d), Math.max(a, d)];
  // Recover the smaller root from the product to avoid cancellation near a quadratic.
  const delta = Math.sqrt(discriminant);
  const k = -(q + (q < 0 ? -delta : delta)) / 2;
  for (const t of p === 0 ? [-r / q] : [k / p, r / k]) {
    if (t > 0 && t < 1) {
      const u = 1 - t;
      values.push(u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d);
    }
  }
  return [Math.min(...values), Math.max(...values)];
}

function arcBounds(from: Point, to: Point, { rx, ry, angle, large, sweep }: Arc, map: Affine): Rect {
  // Convert the endpoint form to a unit circle in the ellipse's rotated frame.
  const phi = ((angle % 360) * Math.PI) / 180,
    cos = Math.cos(phi),
    sin = Math.sin(phi);
  const dx = (from.x - to.x) / 2,
    dy = (from.y - to.y) / 2;
  let x = (cos * dx + sin * dy) / rx,
    y = (cos * dy - sin * dx) / ry;
  const scale = Math.max(1, Math.hypot(x, y));
  x /= scale;
  y /= scale;
  rx *= scale;
  ry *= scale;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 / (x * x + y * y) - 1));
  const cx = k * y,
    cy = -k * x;
  const start = Math.atan2(y - cy, x - cx),
    end = Math.atan2(-y - cy, -x - cx);
  const turn = 2 * Math.PI;
  const distance = (t: number) => ((sweep ? t - start : start - t) + turn) % turn;
  function axis(a: number, b: number, u: number, v: number): [number, number] {
    const center = (a + b) / 2 + u * cx + v * cy,
      peak = Math.atan2(v, u);
    const values = [a, b];
    for (const t of [peak, peak + Math.PI])
      if (distance(t) <= distance(end)) values.push(center + u * Math.cos(t) + v * Math.sin(t));
    return [Math.min(...values), Math.max(...values)];
  }
  const [a, b, c, d] = map;
  const p = apply(map, from),
    q = apply(map, to);
  const [left, right] = axis(p.x, q.x, rx * (a * cos + c * sin), ry * (c * cos - a * sin));
  const [top, bottom] = axis(p.y, q.y, rx * (b * cos + d * sin), ry * (d * cos - b * sin));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function curveBounds(from: Point, to: Point, curve: Bezier | Arc, map: Affine = identity): Rect {
  if (curve.kind === "arc") return arcBounds(from, to, curve, map);
  from = apply(map, from);
  to = apply(map, to);
  const first = apply(map, curve.first),
    last = apply(map, curve.last);
  const [x, right] = range(from.x, first.x, last.x, to.x);
  const [y, bottom] = range(from.y, first.y, last.y, to.y);
  return { x, y, width: right - x, height: bottom - y };
}
