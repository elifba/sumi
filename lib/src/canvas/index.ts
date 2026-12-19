import type { Rect } from "../geometry/index.js";
export { Grid, Ruler } from "./grid.js";
export type Unit = "mm" | "cm" | "in" | "pt" | "px";
type Sides = number | readonly number[];
type Origin = "inner" | "paper" | "center" | readonly [number, number];
export type Canvas = Readonly<{
  unit: Unit;
  origin: Origin;
  inner: Rect;
  trim: Rect;
  bleed: Rect;
  toUnit: (value: number, from: Unit) => number;
}>;
type Sheet = {
  width: number;
  height: number;
  unit?: Unit;
  margin?: Sides;
  bleed?: Sides;
  origin?: Origin;
};
const millimeters = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, px: 25.4 / 96 };

function sides(input: Sides): [number, number, number, number] {
  const values = typeof input === "number" ? [input] : input;
  if (
    !Array.isArray(values) ||
    !values.length ||
    values.length > 4 ||
    Array.from(values).some((n) => !Number.isFinite(n) || n < 0)
  ) {
    throw new RangeError("Use one to four nonnegative sides.");
  }
  const [top, right = top, bottom = top, left = right] = values;
  return [top, right, bottom, left];
}

function box(x: number, y: number, width: number, height: number): Rect {
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
    throw new RangeError("Use finite coordinates and positive box dimensions.");
  return Object.freeze({ x, y, width, height });
}

export function Canvas({ width, height, unit = "mm", margin = 0, bleed = 0, origin = "inner" }: Sheet): Canvas {
  if (!Object.hasOwn(millimeters, unit)) throw new RangeError("Unknown canvas unit.");
  const [t, r, b, l] = sides(margin);
  const [bt, br, bb, bl] = sides(bleed);
  if (typeof origin !== "string") {
    if (!Array.isArray(origin) || origin.length !== 2) throw new RangeError("Invalid trim origin.");
    origin = Object.freeze([origin[0], origin[1]] as const);
  }
  const [x, y] =
    origin === "center"
      ? [-width / 2, -height / 2]
      : origin === "inner"
        ? [-l, -t]
        : origin === "paper"
          ? [0, 0]
          : origin;
  return Object.freeze({
    unit,
    origin,
    toUnit: (value: number, from: Unit) => convertUnit(value, from, unit),
    trim: box(x, y, width, height),
    inner: box(x + l, y + t, width - l - r, height - t - b),
    bleed: box(x - bl, y - bt, width + bl + br, height + bt + bb),
  });
}

export function convertUnit(value: number, from: Unit, to: Unit): number {
  if (!Number.isFinite(value)) throw new RangeError("Invalid unit conversion.");
  const result = value * (millimeters[from] / millimeters[to]);
  if (!Number.isFinite(result)) throw new RangeError("Invalid unit conversion.");
  return result;
}
