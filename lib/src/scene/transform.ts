import { convertUnit, type Canvas } from "../canvas/index.js";
import { compose, inverse, rotate, translate, type Affine, type Rect } from "../geometry/index.js";
import type { Occurrence } from "../core/index.js";
import { project, type Box } from "./bounds.js";
import { appearance, type Appearance } from "./paint.js";

function operation(name: string, [a = 0, b, c = 0, d = 0, e = 0, f = 0]: readonly number[]): Affine {
  switch (name) {
    case "translate":
      return translate(a, b ?? 0);
    case "scale":
      return [a, 0, 0, b ?? a, 0, 0];
    case "rotate":
      return rotate(a, b, c);
    case "skewX":
      return [1, 0, Math.tan((a * Math.PI) / 180), 1, 0, 0];
    case "skewY":
      return [1, Math.tan((a * Math.PI) / 180), 0, 1, 0, 0];
    case "matrix":
      return [a, b ?? 0, c, d, e, f];
    default:
      throw new TypeError("Invalid SVG transform.");
  }
}

function transform(parent: Affine, node: Occurrence): Affine {
  let result = parent;
  for (const { name, values } of node.transforms ?? []) result = compose(result, operation(name, values));
  return result;
}

export type Viewport = { map: Affine; width: number; height: number; window?: Rect | true };

export function descend(node: Occurrence, parent: Viewport, isFrame: boolean, use?: Occurrence): Viewport {
  const map = transform(parent.map, node);
  return isFrame ? nested(node, parent, map, use) : { width: parent.width, height: parent.height, map };
}

function rectangle(map: Affine, rect: Rect): Rect | true {
  if ((map[0] || map[3]) && (map[1] || map[2])) return true;
  const { x, y, w, h } = project(map, rect);
  return { x, y, width: w, height: h };
}

export function intersect(parent: Rect | boolean, box: Rect | true): Rect | true {
  if (!parent) return box;
  if (parent === true || box === true) return true;
  const x = Math.max(parent.x, box.x),
    y = Math.max(parent.y, box.y);
  const right = Math.min(parent.x + parent.width, box.x + box.width);
  const bottom = Math.min(parent.y + parent.height, box.y + box.height);
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

function space(units: string, view: Viewport, box: Box | null): Viewport | undefined {
  if (units === "userSpaceOnUse") return view;
  const [a, b, c, d] = view.map;
  if (units !== "objectBoundingBox" || !box || !box.w || !box.h || b || c) return;
  return {
    width: 1,
    height: 1,
    map: [
      a < 0 ? -box.w : box.w,
      0,
      0,
      d < 0 ? -box.h : box.h,
      a < 0 ? box.x + box.w : box.x,
      d < 0 ? box.y + box.h : box.y,
    ],
  };
}

function region(node: Occurrence, view: Viewport, map: Affine): Rect | true {
  const attrs = node.original.attrs;
  const mask = node.tag === "mask";
  const offset = mask ? "-10%" : 0,
    size = mask ? "120%" : 0;
  return rectangle(map, {
    x: local(attrs.x ?? offset, view.width),
    y: local(attrs.y ?? offset, view.height),
    width: local(attrs.width ?? size, view.width),
    height: local(attrs.height ?? size, view.height),
  });
}

export function clipBox(clip: Occurrence, view: Viewport, box: Box | null, inherited: Appearance): Rect | true {
  const child = clip.children[0];
  if (
    clip.children.length !== 1 ||
    child?.kind !== "element" ||
    child.tag !== "rect" ||
    child.attrs.rx ||
    child.attrs.ry ||
    [clip, child].some(
      (node) =>
        node.attrs["clip-path"] ||
        node.attrs.mask ||
        node.css["clip-path"] ||
        node.css.mask ||
        (node.css.display ?? node.attrs.display) === "none" ||
        (node.css.visibility ?? node.attrs.visibility) === "hidden",
    )
  )
    return true;
  const mask = clip.tag === "mask";
  const units = mask ? clip.attrs.maskContentUnits : clip.attrs.clipPathUnits;
  const content = space(units ?? "userSpaceOnUse", view, box);
  if (!content) return true;
  // The bounding-box transform changes coordinates, but a clip's percentages still use the viewport.
  const area = region(child, view, transform(transform(content.map, clip), child));
  const paint = appearance(child, appearance(clip, inherited));
  if (paint.visibility === "hidden") return true;
  if (!mask) return area;
  if (clip.transforms?.length || (paint.stroke && paint.stroke !== "none")) return true;
  // Chromium and librsvg disagree on these bounding-box masks.
  if (
    units === "objectBoundingBox" &&
    (clip.attrs.maskUnits === "userSpaceOnUse" ||
      ["x", "y", "width", "height"].some((key) => child.attrs[key]?.endsWith("%")))
  )
    return true;
  const fill = (paint.fill ?? "black").toLowerCase();
  if (
    ["none", "black", "#000", "#000000", "transparent"].includes(fill) ||
    paint.opacity === "0" ||
    paint["fill-opacity"] === "0"
  )
    return { x: 0, y: 0, width: 0, height: 0 };
  if (
    !["white", "#fff", "#ffffff"].includes(fill) ||
    Number(paint.opacity ?? 1) !== 1 ||
    Number(paint["fill-opacity"] ?? 1) !== 1
  )
    return true;
  const bounds = space(clip.attrs.maskUnits ?? "objectBoundingBox", view, box);
  return bounds ? intersect(area, region(clip, bounds, bounds.map)) : true;
}
export type SceneCanvas = Canvas &
  Readonly<{
    localToMm: Affine;
    mmToLocal: Affine;
    mmToPDF: Affine;
    pdfToMm: Affine;
  }>;

export function coordinates(canvas: Canvas, localToMm: Affine): SceneCanvas {
  const { trim, bleed, unit } = canvas;
  const points = convertUnit(1, "mm", "pt");
  const left = convertUnit(trim.x - bleed.x, unit, "pt");
  const bottom = convertUnit(bleed.y - trim.y + bleed.height, unit, "pt");
  const mmToPDF: Affine = [points, 0, 0, -points, left, bottom];
  return Object.freeze({
    ...canvas,
    localToMm: Object.freeze(localToMm),
    mmToLocal: Object.freeze(inverse(localToMm)),
    mmToPDF: Object.freeze(mmToPDF),
    pdfToMm: Object.freeze(inverse(mmToPDF)),
  });
}

export function trimSize({ trim, unit }: Pick<Canvas, "trim" | "unit">) {
  return { width: convertUnit(trim.width, unit, "mm"), height: convertUnit(trim.height, unit, "mm") };
}

export function viewport(root: Occurrence, canvas: Canvas): Viewport {
  const mm = convertUnit(1, canvas.unit, "mm");
  const { width, height } = canvas.bleed;
  if (root.meta.origin === "authored")
    return { width, height, map: [mm, 0, 0, mm, -canvas.trim.x * mm, -canvas.trim.y * mm] };
  return frame(root, width * mm, height * mm, convertUnit(1, "px", "mm"));
}

export function local(value: unknown, span: number): number {
  if (typeof value === "number") return value;
  const text = String(value);
  if (text.endsWith("%")) return (parseFloat(text) * span) / 100;
  const unit = text.slice(-2);
  if (unit === "px" || unit === "in" || unit === "mm" || unit === "cm" || unit === "pt")
    return convertUnit(parseFloat(text), unit, "px");
  return Number(text);
}

function nested(node: Occurrence, parent: Viewport, base: Affine, use?: Occurrence): Viewport {
  const { attrs } = node.original;
  const x = local(attrs.x ?? 0, parent.width);
  const y = local(attrs.y ?? 0, parent.height);
  const width = local(use?.original.attrs.width ?? attrs.width ?? "100%", parent.width);
  const height = local(use?.original.attrs.height ?? attrs.height ?? "100%", parent.height);
  const view = frame(node, width, height, 1);
  return {
    ...view,
    map: compose(compose(base, translate(x, y)), view.map),
    window: rectangle(base, { x, y, width, height }),
  };
}

function frame(node: Occurrence, width: number, height: number, unit: number): Viewport {
  if (width <= 0 || height <= 0) throw new RangeError("Expected positive viewport dimensions.");
  if (!node.viewBox) return { map: [unit, 0, 0, unit, 0, 0], width: width / unit, height: height / unit };
  const [x = 0, y = 0, w = 0, h = 0] = node.viewBox;
  if (w <= 0 || h <= 0) throw new RangeError("Expected positive viewport dimensions.");
  const sx = width / w,
    sy = height / h;
  const aspect = node.attrs.preserveAspectRatio?.trim().replace(/\s+/g, " ") ?? "xMidYMid meet";
  if (aspect === "none") return { width: w, height: h, map: [sx, 0, 0, sy, -x * sx, -y * sy] };
  const match = /^x(Min|Mid|Max)Y(Min|Mid|Max)(?:\s+(meet|slice))?$/.exec(aspect);
  if (!match) throw new TypeError("Invalid preserveAspectRatio.");
  const scale = match[3] === "slice" ? Math.max(sx, sy) : Math.min(sx, sy);
  const dx = (width - w * scale) * (match[1] === "Max" ? 1 : match[1] === "Mid" ? 0.5 : 0);
  const dy = (height - h * scale) * (match[2] === "Max" ? 1 : match[2] === "Mid" ? 0.5 : 0);
  return {
    // Percentages use the viewBox, including when alignment leaves space around it.
    width: w,
    height: h,
    map: [scale, 0, 0, scale, dx - x * scale, dy - y * scale],
  };
}
