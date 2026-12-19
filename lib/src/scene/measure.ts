import { convertUnit, type Canvas } from "../canvas/index.js";
import { preRender, type NodeMeta, type Occurrence, type PreRender, type Document } from "../core/index.js";
import { coordinates, local, nested, transform, viewport, type SceneCanvas, type Viewport } from "./transform.js";
import { apply, compose, translate, curveBounds, pitch, type Line, type Point } from "../geometry/index.js";
import { appearance } from "./paint.js";

type Box = Readonly<{ x: number; y: number; w: number; h: number }>;
type Stroke = Line & { width?: number };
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
  select: (selector: string) => SceneNode[];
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
  const strokes = new Map<SceneNode, Stroke[]>();
  function visit(
    node: Occurrence,
    prefix: string,
    parentView: Viewport,
    parent: Record<string, string>,
    hidden = false,
    clipped = false,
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
    clipped ||=
      (frame && paint.overflow !== "visible") ||
      [node.css.mask ?? attrs.mask, node.css["clip-path"] ?? attrs["clip-path"]].some(
        (value) => value && value !== "none",
      );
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
    strokes.set(record, lines);
    const size = (key: string, span: number) => local(original.attrs[key] ?? 0, span);
    const x = (key: string) => size(key, view.width);
    const y = (key: string) => size(key, view.height);
    const diagonal = Math.hypot(view.width, view.height) / Math.SQRT2;
    const weight = local(paint["stroke-width"] ?? 1, diagonal) * scale;
    const outlined = !!paint.stroke && paint.stroke !== "none" && paint["stroke-opacity"] !== "0";
    const width = outlined ? weight : 0;
    function segment(from: Point, to: Point): void {
      const { x: x1, y: y1 } = apply(map, from);
      const { x: x2, y: y2 } = apply(map, to);
      const length = Math.hypot(x2 - x1, y2 - y1);
      if (!length) return;
      lines.push({ from: { x: x1, y: y1 }, to: { x: x2, y: y2 }, ...(uniform && { width }) });
      const box = bounds(x1, y1, x2, y2);
      record.geometryBboxMm = union(record.geometryBboxMm, box);
      if (outlined && width > 0) {
        const dx = ((width / 2) * Math.abs(y2 - y1)) / length,
          dy = ((width / 2) * Math.abs(x2 - x1)) / length;
        record.strokeBboxMm = union(record.strokeBboxMm, {
          x: box.x - dx,
          y: box.y - dy,
          w: box.w + 2 * dx,
          h: box.h + 2 * dy,
        });
      }
    }
    function include(child: SceneNode): void {
      for (const line of strokes.get(child) ?? []) lines.push(line);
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
      if (tag === "path" && node.path) {
        for (const { from, to, curve } of node.path.segments) {
          if (!curve) segment(from, to);
          else {
            const { x: left, y: top, width: w, height: h } = curveBounds(from, to, curve, map);
            record.geometryBboxMm = union(record.geometryBboxMm, { x: left, y: top, w, h });
            if (outlined) record.bboxKind.stroke = "unknown";
          }
        }
        if (node.path.segments.length > 1 && outlined) record.bboxKind.stroke = "unknown";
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
          for (const px of [left, right])
            for (const py of [top, bottom]) {
              const p = apply(map, { x: px, y: py });
              record.geometryBboxMm = union(record.geometryBboxMm, { ...p, w: 0, h: 0 });
            }
          if ((a * b || c * d) && (attrs.rx || attrs.ry)) record.bboxKind.geometry = "unknown";
        } else {
          const radius = size("r", diagonal);
          const rx = tag === "circle" ? radius : x("rx"),
            ry = tag === "circle" ? radius : y("ry");
          const center = apply(map, { x: x("cx"), y: y("cy") });
          const dx = Math.hypot(a * rx, c * ry),
            dy = Math.hypot(b * rx, d * ry);
          record.geometryBboxMm = { x: center.x - dx, y: center.y - dy, w: 2 * dx, h: 2 * dy };
        }
        const box = record.geometryBboxMm;
        if (box && outlined && width > 0) {
          if (tag === "rect" && (a * b || c * d)) record.bboxKind.stroke = "unknown";
          record.strokeBboxMm = { x: box.x - width / 2, y: box.y - width / 2, w: box.w + width, h: box.h + width };
        }
      } else record.bboxKind.geometry = "unknown";
      if (
        (outlined && !uniform) ||
        !Number.isFinite(width) ||
        (paint["stroke-dasharray"] && paint["stroke-dasharray"] !== "none") ||
        (lines.length && paint["stroke-linecap"] && paint["stroke-linecap"] !== "butt")
      )
        record.bboxKind.stroke = "unknown";
      if (!hidden && paint.visibility !== "hidden") {
        const filled = tag !== "line" && paint.fill !== "none" && paint["fill-opacity"] !== "0";
        record.inkBboxMm = union(record.strokeBboxMm, filled ? record.geometryBboxMm : null);
      }
    }
    if (record.geometryBboxMm && Object.values(record.geometryBboxMm).some((v) => !Number.isFinite(v)))
      record.bboxKind.geometry = "unknown";
    if (record.bboxKind.geometry === "unknown") {
      record.geometryBboxMm = null;
      record.bboxKind.stroke = "unknown";
    }
    if (record.bboxKind.stroke === "unknown") {
      record.strokeBboxMm = null;
      record.bboxKind.ink = "unknown";
    }
    if (clipped && record.inkBboxMm) record.bboxKind.ink = "unknown";
    if (hidden) record.bboxKind.ink = "analytic";
    if (record.bboxKind.ink === "unknown") record.inkBboxMm = null;
    return record;
  }
  visit(tree.root, "", root, {});
  function select(selector: string): SceneNode[] {
    return nodes.filter(matches(selector));
  }
  return {
    canvas: coordinates(canvas, root.map),
    nodes,
    select,
    pitch(selector, basis = "centerline") {
      const selected = select(selector);
      const lines = selected.flatMap((node) => strokes.get(node) ?? []);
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
      const frame = canvas[box];
      const mm = convertUnit(1, canvas.unit, "mm");
      const left = (frame.x - canvas.trim.x) * mm,
        top = (frame.y - canvas.trim.y) * mm;
      const right = left + frame.width * mm,
        bottom = top + frame.height * mm;
      return select(selector).map((node) => {
        if (node.bboxKind[basis === "ink" ? "ink" : "geometry"] === "unknown") return "needs-dom";
        const extent = basis === "ink" ? node.inkBboxMm : node.geometryBboxMm;
        if (!extent) return null;
        const { x, y, w, h } = extent;
        return Math.min(x - left, y - top, right - (x + w), bottom - (y + h));
      });
    },
  };
}
