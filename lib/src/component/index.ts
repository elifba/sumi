import type { Canvas } from "../canvas/index.js";
import type { Document, ElementNode } from "../core/vnode.js";
import { element } from "../core/vnode.js";
import type { Props } from "../core/vocabulary.js";

const sheets = new WeakMap<ElementNode, Canvas>();
type SVGProps = Omit<Props<"svg">, "width" | "height" | "viewBox" | "xmlns" | "x" | "y"> & { canvas: Canvas };

export function SVG({ canvas, ...props }: SVGProps): ElementNode {
  for (const name of ["width", "height", "viewBox", "xmlns", "x", "y"]) {
    if (Object.hasOwn(props, name)) throw new TypeError(`Set ${name} through Canvas.`);
  }
  const { x, y, width, height } = canvas.bleed;
  const node = element("svg", {
    xmlns: "http://www.w3.org/2000/svg",
    width: `${width}${canvas.unit}`,
    height: `${height}${canvas.unit}`,
    viewBox: [x, y, width, height],
    ...props,
  });
  sheets.set(node, canvas);
  return node;
}

export function canvasOf(root: ElementNode): Canvas {
  const canvas = sheets.get(root);
  if (!canvas) throw new TypeError("Expected an SVG component.");
  return canvas;
}

export function isDrawing(value: unknown): value is Document {
  const root = Array.isArray(value) ? value.at(-1) : value;
  return !!root && typeof root === "object" && sheets.has(root);
}
