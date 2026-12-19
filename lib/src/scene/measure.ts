import { convertUnit, type Canvas } from "../canvas/index.js";
import { preRender, type NodeMeta, type Occurrence, type PreRender, type Document } from "../core/index.js";
import {
  clipBox,
  coordinates,
  local,
  nested,
  transform,
  viewport,
  type SceneCanvas,
  type Viewport,
} from "./transform.js";
import {
  apply,
  compose,
  translate,
  curveBounds,
  pitch,
  type Ellipse,
  type Line,
  type Point,
  type Rect,
} from "../geometry/index.js";
import { dashed, inventory, type Mark, type Inventory } from "./inventory.js";
import { appearance } from "./paint.js";
import { contains, distance, hasArea, overlaps, polygon, ink, type Shape } from "./contact.js";

type Box = Readonly<{ x: number; y: number; w: number; h: number }>;
type Stroke = Line & { width?: number };
type Parts = { lines: Stroke[]; geometry: Shape[] | undefined; ink: Shape[] | undefined };
type Pair<T> = { a: string; b: string } & T;
export type SceneNode = NodeMeta & {
  tag: string;
  id?: string;
  class?: string;
  href?: string;
  geometryBboxMm: Box | null;
  strokeBboxMm: Box | null;
  inkBboxMm: Box | null;
  bboxKind: Record<"geometry" | "stroke" | "ink", "analytic" | "unknown">;
};
export type Scene = Readonly<{
  canvas: SceneCanvas;
  nodes: readonly SceneNode[];
  inventory: () => Inventory;
  select: (selector: string) => SceneNode[];
  distance: (a: string, b: string, basis?: "centerline" | "ink") => Pair<{ distanceMm: number | null | "needs-dom" }>[];
  contains: (a: string, b: string) => Pair<{ contains: boolean | "needs-dom" }>[];
  overlaps: (a: string, b?: string) => Pair<{ overlaps: boolean | "needs-dom" }>[];
  pitch: (selector: string, basis?: "centerline" | "ink") => number[];
  aligned: (selector: string, axis: "x" | "y", tolerance?: number) => boolean | [] | "needs-dom";
  spacing: (selector: string, axis: "x" | "y") => number[] | "needs-dom";
  clearance: (
    selector: string,
    box?: "inner" | "trim" | "bleed",
    basis?: "centerline" | "ink",
  ) => (number | null | "needs-dom")[];
}>;

function bounds(x1: number, y1: number, x2: number, y2: number): Box {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}
function union(a: Box | null, b: Box | null): Box | null {
  if (!a) return b;
  if (!b) return a;
  return bounds(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x + a.w, b.x + b.w), Math.max(a.y + a.h, b.y + b.h));
}
function strokeBounds({ from, to }: Line, width: number): Box {
  const box = bounds(from.x, from.y, to.x, to.y);
  const scale = width / (2 * Math.hypot(box.w, box.h));
  const dx = box.h * scale,
    dy = box.w * scale;
  return { x: box.x - dx, y: box.y - dy, w: box.w + 2 * dx, h: box.h + 2 * dy };
}

function matches(selector: string): (node: SceneNode) => boolean {
  if (/^\.[\w-]+$/.test(selector)) return (node) => node.class?.split(/\s+/).includes(selector.slice(1)) ?? false;
  if (/^#[\w.*-]+$/.test(selector)) {
    const pattern = new RegExp("^" + selector.slice(1).replaceAll(".", "\\.").replaceAll("*", ".*") + "$");
    return (node) => node.id !== undefined && pattern.test(node.id);
  }
  if (/^(?:#[\w.-]+)?(?:\/#?[\w.-]+(?:\[\d+\])?)+$/.test(selector)) return (node) => node.stableKey === selector;
  throw new TypeError("Invalid selector.");
}

function centers(nodes: SceneNode[], axis: "x" | "y"): number[] | "needs-dom" {
  if (axis !== "x" && axis !== "y") throw new TypeError("Expected axis x or y.");
  if (nodes.length === 1) throw new RangeError("Select at least two occurrences.");
  const positions: number[] = [];
  for (const node of nodes) {
    if (node.bboxKind.geometry === "unknown") return "needs-dom";
    const box = node.geometryBboxMm;
    if (!box) throw new RangeError("An empty shape has no center.");
    positions.push(axis === "x" ? box.x + box.w / 2 : box.y + box.h / 2);
  }
  return positions.toSorted((a, b) => a - b);
}

export function inspectScene(input: Document | PreRender, canvas: Canvas): Scene {
  const tree = "root" in input ? input : preRender(input);
  const root = viewport(tree.root, canvas);
  const nodes: SceneNode[] = [];
  const parts = new Map<SceneNode, Parts>();
  const marks: Mark[] = [];
  const dashBudget = { remaining: 200000 };
  function visit(
    node: Occurrence,
    prefix: string,
    parentView: Viewport,
    parent: Record<string, string>,
    hidden = false,
    clipped: boolean | Rect = false,
    use?: Occurrence,
  ): SceneNode {
    const { tag, attrs, original } = node;
    const base = transform(parentView.map, node);
    const frame = node !== tree.root && (tag === "svg" || tag === "symbol");
    const view = frame ? nested(node, parentView, base, use) : { ...parentView, map: base };
    const { map } = view;
    const [a, b, c, d] = map;
    const scale = Math.hypot(a, b);
    const uniform = scale === Math.hypot(c, d) && a * c + b * d === 0;
    const paint = appearance(node, parent);
    if (node.strokeWidth !== undefined) paint["stroke-width"] = String(node.strokeWidth);
    hidden ||= paint.display === "none" || paint.opacity === "0";
    const mask = node.css.mask ?? attrs.mask,
      clip = node.css["clip-path"] ?? attrs["clip-path"];
    if ((frame && paint.overflow !== "visible") || (mask && mask !== "none")) clipped = true;
    if (clip && clip !== "none") clipped = clipped ? true : clipBox(tree.ids.get(clip.slice(5, -1)), view);
    const stableKey = prefix + node.meta.stableKey;
    const href = attrs.href ?? attrs["xlink:href"];
    const record: SceneNode = {
      ...node.meta,
      stableKey,
      tag,
      ...(attrs.id && { id: attrs.id }),
      ...(attrs.class && { class: attrs.class }),
      ...(href && { href }),
      geometryBboxMm: null,
      strokeBboxMm: null,
      inkBboxMm: null,
      bboxKind: { geometry: "analytic", stroke: "analytic", ink: "analytic" },
    };
    nodes.push(record);
    const lines: Stroke[] = [];
    const part: Parts = { lines, geometry: [], ink: [] };
    parts.set(record, part);
    const size = (key: string, span: number) => local(original.attrs[key] ?? 0, span);
    const x = (key: string) => size(key, view.width);
    const y = (key: string) => size(key, view.height);
    const diagonal = Math.hypot(view.width, view.height) / Math.SQRT2;
    const weight = local(paint["stroke-width"] ?? 1, diagonal) * scale;
    const outlined = !!paint.stroke && paint.stroke !== "none" && paint["stroke-opacity"] !== "0";
    const width = outlined ? weight : 0;
    function segment(from: Point, to: Point): void {
      const start = apply(map, from),
        end = apply(map, to);
      if (start.x === end.x && start.y === end.y) return;
      const line = { from: start, to: end, ...(uniform && { width }) };
      lines.push(line);
      const box = bounds(start.x, start.y, end.x, end.y);
      record.geometryBboxMm = union(record.geometryBboxMm, box);
      if (width > 0) record.strokeBboxMm = union(record.strokeBboxMm, strokeBounds(line, width));
    }
    function include(child: SceneNode): void {
      const source = parts.get(child);
      if (!source) throw new Error("Missing child measurement.");
      for (const line of source.lines) lines.push(line);
      for (const key of ["geometry", "ink"] as const) {
        const shapes = source[key];
        if (!shapes) part[key] = undefined;
        else for (const shape of shapes) part[key]?.push(shape);
      }
      record.geometryBboxMm = union(record.geometryBboxMm, child.geometryBboxMm);
      record.strokeBboxMm = union(record.strokeBboxMm, child.strokeBboxMm);
      record.inkBboxMm = union(record.inkBboxMm, child.inkBboxMm);
      for (const key of ["geometry", "stroke", "ink"] as const)
        if (child.bboxKind[key] === "unknown") record.bboxKind[key] = "unknown";
    }
    if (tag === "use" && href) {
      const target = tree.ids.get(href.slice(1));
      if (target) {
        const placement = { ...view, map: compose(map, translate(x("x"), y("y"))) };
        include(visit(target, stableKey + "/", placement, paint, hidden, clipped, node));
      }
    } else if (tag === "svg" || tag === "g" || tag === "symbol") {
      for (const child of node.children)
        if (
          child.kind === "element" &&
          !["title", "desc", "metadata", "style", "symbol", "mask", "clipPath", "defs"].includes(child.tag)
        )
          include(visit(child, prefix, view, paint, hidden, clipped));
    } else {
      let shape: Shape | undefined;
      let ellipse: Ellipse | undefined;
      let compound = false;
      if (tag === "path" && node.path) {
        for (const [index, { from, to, curve, start }] of node.path.segments.entries()) {
          if (index && start) compound = true;
          if (index && !start && outlined) record.bboxKind.stroke = "unknown";
          if (!curve) segment(from, to);
          else {
            const { x: left, y: top, width: w, height: h } = curveBounds(from, to, curve, map);
            record.geometryBboxMm = union(record.geometryBboxMm, { x: left, y: top, w, h });
            if (outlined) record.bboxKind.stroke = "unknown";
          }
        }
      } else if (tag === "polygon" || tag === "polyline") {
        const points = node.points ?? [];
        let first: Point | undefined, previous: Point | undefined;
        for (let i = 0; i < points.length; i += 2) {
          const px = points[i],
            py = points[i + 1];
          if (px === undefined || py === undefined) throw new TypeError("Expected coordinate pairs.");
          const point = { x: px, y: py };
          first ??= point;
          if (previous) segment(previous, point);
          previous = point;
        }
        if (tag === "polygon" && first && previous) segment(previous, first);
        if (outlined && lines.length > 1) record.bboxKind.stroke = "unknown";
      } else if (tag === "line") segment({ x: x("x1"), y: y("y1") }, { x: x("x2"), y: y("y2") });
      else if (tag === "rect" || tag === "circle" || tag === "ellipse") {
        if (tag === "rect") {
          const left = x("x"),
            top = y("y"),
            right = left + x("width"),
            bottom = top + y("height");
          if (!(right > left && bottom > top)) return record;
          const corners = [
            { x: left, y: top },
            { x: right, y: top },
            { x: right, y: bottom },
            { x: left, y: bottom },
          ].map((p) => apply(map, p));
          for (const p of corners) record.geometryBboxMm = union(record.geometryBboxMm, { ...p, w: 0, h: 0 });
          if (!attrs.rx && !attrs.ry && a * d !== b * c) shape = polygon(corners);
          if ((a * b || c * d) && (attrs.rx || attrs.ry)) record.bboxKind.geometry = "unknown";
        } else {
          const radius = size("r", diagonal);
          const rx = tag === "circle" ? radius : x("rx"),
            ry = tag === "circle" ? radius : y("ry");
          const localCenter = { x: x("cx"), y: y("cy") };
          if (!(rx > 0 && ry > 0)) return record;
          ellipse = { center: localCenter, rx, ry };
          const center = apply(map, localCenter);
          const dx = Math.hypot(a * rx, c * ry),
            dy = Math.hypot(b * rx, d * ry);
          record.geometryBboxMm = { x: center.x - dx, y: center.y - dy, w: 2 * dx, h: 2 * dy };
          if (uniform && rx === ry && dx > 0) shape = { center, radius: dx };
        }
        const box = record.geometryBboxMm;
        if (box && outlined && width > 0) {
          if (tag === "rect" && (a * b || c * d)) record.bboxKind.stroke = "unknown";
          record.strokeBboxMm = { x: box.x - width / 2, y: box.y - width / 2, w: box.w + width, h: box.h + width };
        }
      } else record.bboxKind.geometry = "unknown";
      const dash = paint["stroke-dasharray"];
      let pattern = width > 0 && dash && dash !== "none" ? dash.split(/[\s,]+/).map(Number) : [];
      if (pattern.length && pattern.every((n) => n === 0)) pattern = [];
      const butt = (paint["stroke-linecap"] ?? "butt") === "butt";
      const painted =
        !butt || !pattern.length || pattern.length % 2 === 1 || pattern.some((n, i) => i % 2 === 0 && n > 0);
      if ((outlined && !uniform) || !Number.isFinite(width) || (width > 0 && lines.length && !butt))
        record.bboxKind.stroke = "unknown";
      if (lines.length && !node.path?.segments.some((edge) => edge.curve || (compound && edge.close))) {
        shape = {
          edges: lines,
          closed: tag === "polygon" || !!node.path?.closed,
          evenodd: paint["fill-rule"] === "evenodd",
        };
      }
      if (record.geometryBboxMm) part.geometry = shape ? [shape] : undefined;
      let stroke: Shape | undefined;
      if (!painted) {
        record.strokeBboxMm = null;
        record.bboxKind.stroke = "analytic";
      } else if (pattern.length && record.bboxKind.stroke === "analytic") {
        const runs =
          lines.length === 1 ? dashed({ edges: lines, closed: false }, pattern, scale, dashBudget) : undefined;
        if (!runs) record.bboxKind.stroke = "unknown";
        else {
          const edges = runs.flatMap((run) => run.edges);
          record.strokeBboxMm = null;
          for (const edge of edges) record.strokeBboxMm = union(record.strokeBboxMm, strokeBounds(edge, width));
          stroke = { edges, closed: false };
        }
      }
      hidden ||= paint.visibility === "hidden";
      if (!hidden) {
        const filled =
          paint.fill !== "none" &&
          paint["fill-opacity"] !== "0" &&
          (!lines.length || hasArea(node.path?.segments ?? lines));
        if ((filled || width > 0) && (record.geometryBboxMm || record.bboxKind.geometry === "unknown"))
          marks.push({
            path: node.path,
            map,
            scale: uniform ? scale : undefined,
            paint,
            width,
            painted,
            pattern,
            filled,
            clip: clipped,
            shape,
            ellipse,
          });
        record.inkBboxMm = union(record.strokeBboxMm, filled ? record.geometryBboxMm : null);
        if (record.inkBboxMm && !clipped && record.bboxKind.stroke === "analytic") {
          const miter =
            (paint["stroke-linejoin"] ?? "miter") === "miter" && Number(paint["stroke-miterlimit"] ?? 4) >= Math.SQRT2;
          part.ink = stroke
            ? ink(stroke, false, width, false)
            : shape && !(filled && compound) && !(tag === "rect" && width > 0 && !miter)
              ? ink(shape, filled, painted ? width : 0, tag === "rect")
              : undefined;
        }
      }
    }
    if (record.geometryBboxMm && Object.values(record.geometryBboxMm).some((v) => !Number.isFinite(v)))
      record.bboxKind.geometry = "unknown";
    if (record.bboxKind.geometry === "unknown") {
      part.geometry = undefined;
      record.geometryBboxMm = null;
      record.bboxKind.stroke = "unknown";
    }
    if (record.bboxKind.stroke === "unknown") {
      record.strokeBboxMm = null;
      record.bboxKind.ink = "unknown";
    }
    if (clipped && record.inkBboxMm) record.bboxKind.ink = "unknown";
    if (hidden) record.bboxKind.ink = "analytic";
    if (record.bboxKind.ink === "unknown") {
      record.inkBboxMm = null;
      part.ink = undefined;
    }
    return record;
  }
  const document = visit(tree.root, "", root, {});
  const mm = convertUnit(1, canvas.unit, "mm");
  function clearance(extent: Box | null, frame: Rect): number | null {
    if (!extent) return null;
    const left = (frame.x - canvas.trim.x) * mm,
      top = (frame.y - canvas.trim.y) * mm;
    const right = left + frame.width * mm,
      bottom = top + frame.height * mm;
    const { x, y, w, h } = extent;
    return Math.min(x - left, y - top, right - (x + w), bottom - (y + h));
  }
  function select(selector: string): SceneNode[] {
    return nodes.filter(matches(selector));
  }
  function pairs<T>(a: string, b: string, measure: (left: SceneNode, right: SceneNode) => T): Pair<T>[] {
    const left = select(a),
      right = a === b ? left : select(b);
    const seen = new Set<SceneNode>(),
      candidates = new Set(right);
    const shared = left.filter((node) => candidates.has(node)).length;
    if (left.length * right.length - (shared * (shared + 1)) / 2 > 200000)
      throw new RangeError("Spatial pair limit exceeded.");
    const result: Pair<T>[] = [];
    for (const first of left) {
      for (const second of right) {
        if (first === second || (candidates.has(first) && seen.has(second))) continue;
        result.push({ a: first.stableKey, b: second.stableKey, ...measure(first, second) });
      }
      seen.add(first);
    }
    return result;
  }
  return {
    canvas: coordinates(canvas, root.map),
    nodes,
    select,
    inventory: () => inventory(marks, document, clearance(document.inkBboxMm, canvas.trim)),
    distance(a, b, basis = "centerline") {
      if (basis !== "centerline" && basis !== "ink") throw new TypeError("Expected centerline or ink.");
      const key = basis === "ink" ? "ink" : "geometry";
      return pairs(a, b, (first, second) => {
        const left = parts.get(first)?.[key],
          right = parts.get(second)?.[key];
        if (left?.length === 0 || right?.length === 0) return { distanceMm: null };
        if (!left || !right) return { distanceMm: "needs-dom" as const };
        let min = Infinity;
        for (const x of left) for (const y of right) min = Math.min(min, distance(x, y));
        return { distanceMm: Number.isFinite(min) ? min : ("needs-dom" as const) };
      });
    },
    contains(a, b) {
      return pairs(a, b, (first, second) => {
        const left = parts.get(first)?.geometry,
          right = parts.get(second)?.geometry;
        if (left?.length === 0 || right?.length === 0) return { contains: false };
        const outer = first.geometryBboxMm,
          inner = second.geometryBboxMm;
        if (
          outer &&
          inner &&
          (inner.x < outer.x ||
            inner.y < outer.y ||
            inner.x + inner.w > outer.x + outer.w ||
            inner.y + inner.h > outer.y + outer.h)
        )
          return { contains: false };
        if (!left || !right) return { contains: "needs-dom" as const };
        for (const y of right) {
          if (!left.some((x) => contains(x, y))) {
            if (left.length > 1 && left.some((x) => overlaps(x, y))) return { contains: "needs-dom" as const };
            return { contains: false };
          }
        }
        return { contains: true };
      });
    },
    overlaps(a, b = a) {
      return pairs(a, b, (first, second) => {
        const left = parts.get(first)?.geometry,
          right = parts.get(second)?.geometry;
        if (left?.length === 0 || right?.length === 0) return { overlaps: false };
        const one = first.geometryBboxMm,
          two = second.geometryBboxMm;
        if (
          one &&
          two &&
          (one.x + one.w < two.x || two.x + two.w < one.x || one.y + one.h < two.y || two.y + two.h < one.y)
        )
          return { overlaps: false };
        if (!left || !right) return { overlaps: "needs-dom" as const };
        return { overlaps: left.some((x) => right.some((y) => overlaps(x, y))) };
      });
    },
    pitch(selector, basis = "centerline") {
      const selected = select(selector);
      const lines = selected.flatMap((node) => parts.get(node)?.lines ?? []);
      if (selected.length && !lines.length) throw new RangeError("Select straight segments for pitch.");
      return pitch(lines, basis);
    },
    aligned(selector, axis, tolerance = 0.01) {
      if (!Number.isFinite(tolerance) || tolerance < 0) throw new RangeError("Expected a nonnegative tolerance.");
      const positions = centers(select(selector), axis);
      if (positions === "needs-dom") return positions;
      const first = positions[0],
        last = positions.at(-1);
      if (first === undefined || last === undefined) return [];
      return last <= first + tolerance;
    },
    spacing(selector, axis) {
      const positions = centers(select(selector), axis);
      if (positions === "needs-dom") return positions;
      const gaps: number[] = [];
      let previous: number | undefined;
      for (const position of positions) {
        if (previous !== undefined) gaps.push(position - previous);
        previous = position;
      }
      return gaps;
    },
    clearance(selector, box = "trim", basis = "centerline") {
      return select(selector).map((node) => {
        if (node.bboxKind[basis === "ink" ? "ink" : "geometry"] === "unknown") return "needs-dom";
        const extent = basis === "ink" ? node.inkBboxMm : node.geometryBboxMm;
        return clearance(extent, canvas[box]);
      });
    },
  };
}
