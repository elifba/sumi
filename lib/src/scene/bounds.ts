import { apply, type Affine, type Rect } from "../geometry/index.js";

export type Box = Readonly<{ x: number; y: number; w: number; h: number }>;

export function bounds(x1: number, y1: number, x2: number, y2: number): Box {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}
export function union(a: Box | null, b: Box | null): Box | null {
  if (!a) return b;
  if (!b) return a;
  return bounds(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x + a.w, b.x + b.w), Math.max(a.y + a.h, b.y + b.h));
}

export function project(map: Affine, { x, y, width, height }: Rect): Box {
  const origin = apply(map, { x, y });
  const [a, b, c, d] = map;
  return {
    x: origin.x + Math.min(0, a * width) + Math.min(0, c * height),
    y: origin.y + Math.min(0, b * width) + Math.min(0, d * height),
    w: Math.abs(a * width) + Math.abs(c * height),
    h: Math.abs(b * width) + Math.abs(d * height),
  };
}
