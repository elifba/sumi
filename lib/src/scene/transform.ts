import { convertUnit, type Canvas } from "../canvas/index.js";
import { compose, inverse, rotate, translate, type Affine } from "../geometry/index.js";
import type { Occurrence } from "../core/index.js";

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

export function transform(parent: Affine, node: Occurrence): Affine {
  let result = parent;
  for (const { name, values } of node.transforms ?? []) result = compose(result, operation(name, values));
  return result;
}

export type Viewport = { map: Affine; width: number; height: number };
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

export function nested(node: Occurrence, parent: Viewport, base: Affine, use?: Occurrence): Viewport {
  const { attrs } = node.original;
  const x = local(attrs.x ?? 0, parent.width);
  const y = local(attrs.y ?? 0, parent.height);
  const width = local(use?.original.attrs.width ?? attrs.width ?? "100%", parent.width);
  const height = local(use?.original.attrs.height ?? attrs.height ?? "100%", parent.height);
  const view = frame(node, width, height, 1);
  return { ...view, map: compose(compose(base, translate(x, y)), view.map) };
}

function frame(node: Occurrence, width: number, height: number, unit: number): Viewport {
  if (width <= 0 || height <= 0) throw new RangeError("Expected positive viewport dimensions.");
  const value = node.original.attrs.viewBox;
  if (value === undefined) return { map: [unit, 0, 0, unit, 0, 0], width: width / unit, height: height / unit };
  const box = Array.isArray(value) ? value.filter((v) => v != null && v !== false).join(" ") : String(value);
  const [x = 0, y = 0, w = 0, h = 0] = box
    .trim()
    .split(/[\s,]+/)
    .map(Number);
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
