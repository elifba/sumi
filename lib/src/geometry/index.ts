export { apply, compose, inverse, rotate, translate, identity, type Affine } from "./affine.js";
export { curveBounds, curveLength, curvePoint, type Arc, type Bezier } from "./curve.js";
export { pitch } from "./pitch.js";
export type Point = Readonly<{ x: number; y: number }>;
export type Line = Readonly<{ from: Point; to: Point }>;
export type Rect = Readonly<Point & { width: number; height: number }>;

export function place(origin: Point, dx: number, dy: number): Point {
  const x = origin.x + dx,
    y = origin.y + dy;
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError("Expected finite coordinates.");
  return Object.freeze({ x, y });
}

export function inset(box: Rect, amount: number): Rect {
  const width = box.width - 2 * amount,
    height = box.height - 2 * amount;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
    throw new RangeError("Inset leaves no positive rectangle.");
  return Object.freeze({ ...place(box, amount, amount), width, height });
}

export function hatch(box: Rect, angle: number, step: number, origin: Point = box, limit = 1000): readonly Line[] {
  if (!Number.isFinite(angle) || !Number.isFinite(step) || step <= 0 || !Number.isSafeInteger(limit) || limit < 1)
    throw new RangeError("Invalid hatch angle, step or work limit.");
  const { x, y, width, height } = inset(box, 0);
  const radians = ((angle % 360) * Math.PI) / 180;
  const dx = angle % 180 === 90 || angle % 180 === -90 ? 0 : Math.cos(radians);
  const dy = angle % 180 === 0 ? 0 : Math.sin(radians);
  // Project the four corners onto the unit normal. Each integer step selects one carrier.
  const nx = dx < 0 ? -dy : dy,
    ny = -Math.abs(dx);
  const base = (x - origin.x) * nx + (y - origin.y) * ny;
  const lo = base + Math.min(0, width * nx) + height * ny;
  const hi = base + Math.max(0, width * nx);
  const first = Math.ceil(lo / step),
    last = Math.floor(hi / step);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last - first + 1 > limit)
    throw new RangeError("Hatch work limit exceeded.");
  const lines: Line[] = [];
  for (let i = first; i <= last; i++) {
    const p = place(origin, nx * i * step, ny * i * step);
    let start = -Infinity,
      end = Infinity;
    for (const [a, d, min, max] of [
      [p.x, dx, x, x + width],
      [p.y, dy, y, y + height],
    ] as const) {
      if (d === 0) {
        if (a <= min || a >= max) end = -Infinity;
        continue;
      }
      const t = (min - a) / d,
        u = (max - a) / d;
      start = Math.max(start, Math.min(t, u));
      end = Math.min(end, Math.max(t, u));
    }
    if (end - start > Number.EPSILON * 8 * Math.max(width, height))
      lines.push({ from: place(p, start * dx, start * dy), to: place(p, end * dx, end * dy) });
  }
  return lines;
}
