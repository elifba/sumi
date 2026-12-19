import type { Occurrence } from "../core/index.js";
import {
  apply,
  curveLength,
  type Affine,
  type Arc,
  type Bezier,
  type Ellipse,
  type Line,
  type Point,
  type Rect,
} from "../geometry/index.js";
import type { Shape } from "./contact.js";
import type { Appearance } from "./paint.js";
import type { SceneNode } from "./measure.js";

type Metric<T = number> = T | "incomplete";
export type Inventory = Readonly<{
  plotter: { penDownMm: Metric; penUpMm: Metric; penLifts: Metric; passes: Metric };
  laser: {
    closedCount: Metric;
    openCount: Metric;
    cutLengthMm: Metric;
    duplicateSegments: Metric;
    nearClosedCount: Metric;
  };
  print: {
    minStrokeMm: Metric<number | null>;
    minMarginMm: Metric<number | null>;
    swatches: Metric<string[]>;
    inkBoundsMm: Metric<SceneNode["inkBboxMm"]>;
  };
}>;

export type Mark = {
  stableKey: string;
  path: Occurrence["path"];
  map: Affine;
  scale: number | undefined;
  shape: Shape | undefined;
  ellipse: Ellipse | undefined;
  paint: Appearance;
  filled: boolean;
  width: number;
  clip: boolean | Rect;
  pattern: readonly number[];
  painted: boolean;
};
type Edge = Line & { curve?: { length: number | null; key: string } };
type Run = { edges: readonly Edge[]; closed: boolean };

function metric(known: boolean, value: number): Metric {
  return known && Number.isFinite(value) ? value : "incomplete";
}

function length(edge: Edge): number {
  return edge.curve ? (edge.curve.length ?? NaN) : distance(edge.from, edge.to);
}

function distance(a: Point, b: Point): number {
  // Math.hypot rounds some identical inputs differently in V8 and JavaScriptCore.
  const x = Math.abs(a.x - b.x),
    y = Math.abs(a.y - b.y);
  const max = Math.max(x, y);
  if (max === 0) return 0;
  const ratio = Math.min(x, y) / max;
  return max * Math.sqrt(1 + ratio * ratio);
}

function key({ from, to }: Line, curve?: Bezier | Arc, map?: Affine): string {
  const reverse = from.x > to.x || (from.x === to.x && from.y > to.y);
  const ends = reverse ? [to, from] : [from, to];
  if (!curve || !map) return JSON.stringify(ends);
  if (curve.kind === "arc")
    return JSON.stringify([
      ...ends,
      curve.rx,
      curve.ry,
      curve.angle,
      curve.large,
      curve.sweep !== reverse,
      ...map.slice(0, 4),
    ]);
  const controls = [apply(map, curve.first), apply(map, curve.last)];
  if (reverse) controls.reverse();
  return JSON.stringify([...ends, ...controls]);
}

function runs({ path, map, shape, ellipse }: Mark): Run[] | undefined {
  if (path) {
    const result: Run[] = [];
    const error = 0.001 / path.segments.length;
    let edges: Edge[] = [];
    for (const { from, to, curve, start, command } of path.segments) {
      if (start && edges.length) {
        result.push({ edges, closed: false });
        edges = [];
      }
      const line = { from: apply(map, from), to: apply(map, to) };
      if (curve)
        edges.push({
          ...line,
          curve: { length: curveLength(from, to, curve, error, map), key: key(line, curve, map) },
        });
      else edges.push(line);
      if (command === "Z") {
        result.push({ edges, closed: true });
        edges = [];
      }
    }
    if (edges.length) result.push({ edges, closed: false });
    return result;
  }
  if (ellipse) {
    const { center, rx, ry } = ellipse;
    const start = { x: center.x + rx, y: center.y };
    const end = { x: center.x - rx, y: center.y };
    const first = apply(map, start);
    const half =
      shape && "center" in shape
        ? Math.PI * shape.radius
        : curveLength(start, end, { kind: "arc", rx, ry, angle: 0, large: false, sweep: true }, 0.0005, map);
    const [a, b, c, d] = map;
    const signature = JSON.stringify([
      apply(map, center),
      (a * rx) ** 2 + (c * ry) ** 2,
      (b * rx) ** 2 + (d * ry) ** 2,
      a * b * rx * rx + c * d * ry * ry,
    ]);
    const edge = { from: first, to: first, curve: { length: half === null ? null : 2 * half, key: signature } };
    return [{ edges: [edge], closed: true }];
  }
  if (shape && "edges" in shape) return [shape];
}

function point(edge: Line, t: number): Point {
  if (t === 0) return edge.from;
  if (t === 1) return edge.to;
  return { x: edge.from.x + t * (edge.to.x - edge.from.x), y: edge.from.y + t * (edge.to.y - edge.from.y) };
}

// Restart the dash pattern at each move, and continue the current dash across corners.
export function dashed(
  run: Run,
  pattern: readonly number[],
  scale: number,
  budget: { remaining: number },
): Run[] | undefined {
  if (!pattern.every((n) => Number.isFinite(n) && n >= 0)) return;
  const result: Run[] = [];
  let index = 0,
    remaining = 0;
  let edges: Line[] = [];
  for (const edge of run.edges) {
    if (edge.curve) return;
    const size = length(edge);
    let error = 0;
    for (let start = 0; start < size;) {
      while (remaining === 0) {
        if (--budget.remaining < 0) return;
        remaining = (pattern[index % pattern.length] ?? 0) * scale;
        index++;
      }
      // Compensate for lost low bits so a fractional pattern cannot add a pass at the endpoint.
      const step = remaining - error;
      const end = Math.min(start + step, size);
      if (end <= start) return;
      if (index % 2) edges.push({ from: point(edge, start / size), to: point(edge, end / size) });
      else if (edges.length) {
        result.push({ edges, closed: false });
        edges = [];
      }
      if (end === size) remaining = Math.max(0, start + step - size);
      else {
        error = end - start - step;
        remaining = 0;
      }
      start = end;
    }
  }
  if (edges.length) result.push({ edges, closed: false });
  return result;
}

function clipped(run: Run, box: Rect): Run[] | undefined {
  const result: Run[] = [];
  let edges: Line[] = [];
  let whole = true;
  for (const edge of run.edges) {
    if (edge.curve) return;
    let start = 0,
      end = 1;
    for (const [axis, size] of [
      ["x", "width"],
      ["y", "height"],
    ] as const) {
      const offset = box[axis] - edge.from[axis],
        delta = edge.to[axis] - edge.from[axis];
      if (!delta) {
        if (offset > 0 || offset + box[size] < 0) end = 0;
      } else {
        const a = offset / delta,
          b = (offset + box[size]) / delta;
        start = Math.max(start, Math.min(a, b));
        end = Math.min(end, Math.max(a, b));
      }
    }
    if (start > 0 || end < 1) whole = false;
    if (start > 0 && edges.length) {
      result.push({ edges, closed: false });
      edges = [];
    }
    if (end > start) edges.push({ from: point(edge, start), to: point(edge, end) });
    if (end < 1 && edges.length) {
      result.push({ edges, closed: false });
      edges = [];
    }
  }
  if (edges.length) result.push({ edges, closed: whole && run.closed });
  return result;
}

export function inventory(marks: readonly Mark[], root: SceneNode, margin: number | null): Inventory {
  let down = 0,
    up = 0,
    passes = 0,
    closed = 0,
    open = 0,
    cut = 0,
    duplicates = 0,
    near = 0;
  let previous: Point | undefined;
  const seen = new Set<string>(),
    colors = new Set<string>();
  const budget = { remaining: 200000 };
  let min = Infinity,
    plot = true,
    laser = true,
    knownWidth = true,
    knownColors = true;
  for (const mark of marks) {
    const { paint, scale, width, clip, pattern } = mark;
    if (clip) knownColors = false;
    const color = (value: string) => (value === "currentColor" ? (paint.color ?? "black") : value);
    if (mark.filled) colors.add(color(paint.fill ?? "black"));
    if (!width) continue;
    if (mark.painted) {
      colors.add(color(paint.stroke ?? "black"));
      if (scale === undefined || clip || !Number.isFinite(width)) knownWidth = false;
      min = Math.min(min, width);
    }
    const paths = runs(mark);
    if (!paths || clip === true) {
      laser = plot = false;
      continue;
    }
    for (const run of paths) {
      const cuts = clip ? clipped(run, clip) : [run];
      if (!cuts) {
        laser = plot = false;
        continue;
      }
      for (const path of cuts) {
        const from = path.edges[0]?.from,
          to = path.edges.at(-1)?.to;
        if (!from || !to) continue;
        if (path.closed) closed++;
        else {
          open++;
          const rounding =
            Number.EPSILON * Math.max(Math.abs(from.x), Math.abs(from.y), Math.abs(to.x), Math.abs(to.y));
          if (distance(from, to) <= 0.01 + rounding) near++;
        }
        for (const edge of path.edges) {
          cut += length(edge);
          const id = edge.curve?.key ?? key(edge);
          if (seen.has(id)) duplicates++;
          seen.add(id);
        }
      }
      let plotted: Run[] | undefined = cuts;
      if (pattern.length) {
        plotted = scale ? dashed(run, pattern, scale, budget) : undefined;
        if (clip && plotted) plotted = plotted.flatMap((path) => clipped(path, clip) ?? []);
      }
      if (!plotted) {
        plot = false;
        continue;
      }
      for (const path of plotted) {
        const from = path.edges[0]?.from,
          to = path.edges.at(-1)?.to;
        if (!from || !to) continue;
        if (previous) up += distance(previous, from);
        previous = to;
        passes++;
        for (const edge of path.edges) down += length(edge);
      }
    }
  }
  const boundsKnown = root.bboxKind.ink !== "unknown";
  return {
    plotter: {
      penDownMm: metric(plot, down),
      penUpMm: metric(plot, up),
      penLifts: metric(plot, Math.max(0, passes - 1)),
      passes: metric(plot, passes),
    },
    laser: {
      closedCount: metric(laser, closed),
      openCount: metric(laser, open),
      cutLengthMm: metric(laser, cut),
      duplicateSegments: metric(laser, duplicates),
      nearClosedCount: metric(laser, near),
    },
    print: {
      minStrokeMm: !knownWidth ? "incomplete" : min === Infinity ? null : min,
      minMarginMm: boundsKnown ? margin : "incomplete",
      swatches: knownColors ? [...colors] : "incomplete",
      inkBoundsMm: boundsKnown ? root.inkBboxMm : "incomplete",
    },
  };
}
