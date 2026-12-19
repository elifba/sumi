import { convertUnit, type Canvas } from "../canvas/index.js";
import { preRender, type NodeMeta, type Occurrence, type PreRender, type Document } from "../core/index.js";
import { curveBounds, pitch, type Line } from "../geometry/index.js";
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
  nodes: readonly SceneNode[];
  select: (selector: string) => SceneNode[];
  pitch: (selector: string, basis?: "centerline" | "ink") => number[];
}>;

function bounds(x1: number, y1: number, x2: number, y2: number): Box {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}
function union(a: Box | null, b: Box | null): Box | null {
  if (!a) return b;
  if (!b) return a;
  return bounds(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x + a.w, b.x + b.w), Math.max(a.y + a.h, b.y + b.h));
}

function local(value: unknown, span: number): number {
  if (typeof value === "number") return value;
  const text = String(value);
  if (text.endsWith("%")) return (parseFloat(text) * span) / 100;
  const unit = text.slice(-2);
  if (unit === "px" || unit === "in" || unit === "mm" || unit === "cm" || unit === "pt")
    return convertUnit(parseFloat(text), unit, "px");
  return Number(text);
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

export function inspectScene(input: Document | PreRender, canvas: Canvas): Scene {
  const tree = "root" in input ? input : preRender(input);
  const mm = convertUnit(1, canvas.unit, "mm");
  const nodes: SceneNode[] = [];
  const strokes = new Map<SceneNode, Stroke[]>();
  function visit(
    node: Occurrence,
    prefix: string,
    tx: number,
    ty: number,
    parent: Record<string, string>,
    hidden = false,
  ): SceneNode {
    const { tag, attrs, original } = node;
    const paint = appearance(node, parent);
    if (node.strokeWidth !== undefined) paint["stroke-width"] = String(node.strokeWidth);
    hidden ||= paint.display === "none" || paint.opacity === "0";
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
    const x = (key: string) => tx + size(key, canvas.bleed.width) * mm;
    const y = (key: string) => ty + size(key, canvas.bleed.height) * mm;
    const weight =
      local(paint["stroke-width"] ?? 1, Math.hypot(canvas.bleed.width, canvas.bleed.height) / Math.SQRT2) * mm;
    const outlined = !!paint.stroke && paint.stroke !== "none" && paint["stroke-opacity"] !== "0";
    const width = outlined ? weight : 0;
    function segment(x1: number, y1: number, x2: number, y2: number): void {
      const length = Math.hypot(x2 - x1, y2 - y1);
      if (!length) return;
      lines.push({ from: { x: x1, y: y1 }, to: { x: x2, y: y2 }, width });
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
      if (target) include(visit(target, stableKey + "/", x("x"), y("y"), paint, hidden));
    } else if (tag === "svg" || tag === "g" || tag === "symbol") {
      for (const child of node.children)
        if (
          child.kind === "element" &&
          !["title", "desc", "metadata", "style", "symbol", "mask", "clipPath", "defs"].includes(child.tag)
        )
          include(visit(child, prefix, tx, ty, paint, hidden));
    } else {
      if (tag === "path" && node.path) {
        for (const { from, to, curve } of node.path.segments) {
          if (!curve) segment(tx + from.x * mm, ty + from.y * mm, tx + to.x * mm, ty + to.y * mm);
          else {
            const box = curveBounds(from, to, curve);
            record.geometryBboxMm = union(record.geometryBboxMm, {
              x: tx + box.x * mm,
              y: ty + box.y * mm,
              w: box.width * mm,
              h: box.height * mm,
            });
            if (outlined) record.bboxKind.stroke = "unknown";
          }
        }
        if (node.path.segments.length > 1 && outlined) record.bboxKind.stroke = "unknown";
      } else if (tag === "line") segment(x("x1"), y("y1"), x("x2"), y("y2"));
      else if (tag === "rect" || tag === "circle" || tag === "ellipse") {
        if (tag === "rect")
          record.geometryBboxMm = {
            x: x("x"),
            y: y("y"),
            w: size("width", canvas.bleed.width) * mm,
            h: size("height", canvas.bleed.height) * mm,
          };
        else {
          const radius = size("r", Math.hypot(canvas.bleed.width, canvas.bleed.height) / Math.SQRT2) * mm;
          const rx = tag === "circle" ? radius : size("rx", canvas.bleed.width) * mm,
            ry = tag === "circle" ? radius : size("ry", canvas.bleed.height) * mm;
          record.geometryBboxMm = { x: x("cx") - rx, y: y("cy") - ry, w: 2 * rx, h: 2 * ry };
        }
        const b = record.geometryBboxMm;
        if (outlined && width > 0)
          record.strokeBboxMm = { x: b.x - width / 2, y: b.y - width / 2, w: b.w + width, h: b.h + width };
      } else record.bboxKind.geometry = "unknown";
      if (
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
    if (attrs.transform || (tag === "svg" && node !== tree.root)) record.bboxKind.geometry = "unknown";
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
    if (attrs.mask || attrs["clip-path"] || node.css.mask || node.css["clip-path"]) record.bboxKind.ink = "unknown";
    if (record.bboxKind.ink === "unknown") record.inkBboxMm = null;
    return record;
  }
  visit(tree.root, "", -canvas.trim.x * mm, -canvas.trim.y * mm, {});
  function select(selector: string): SceneNode[] {
    return nodes.filter(matches(selector));
  }
  return {
    nodes,
    select,
    pitch(selector, basis = "centerline") {
      const selected = select(selector);
      const lines = selected.flatMap((node) => strokes.get(node) ?? []);
      if (selected.length && !lines.length) throw new RangeError("Select straight segments for pitch.");
      return pitch(lines, basis);
    },
  };
}
