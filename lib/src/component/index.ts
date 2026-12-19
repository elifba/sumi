import type { RenderOptions } from "../core/extension.js";
import { Canvas, convertUnit, type Unit } from "../canvas/index.js";
import { sheets } from "../canvas/sheet.js";
import type { Document, ElementNode } from "../core/vnode.js";
import { element, imported } from "../core/vnode.js";
import { authoredRoot } from "../core/style.js";
import type { Props } from "../core/vocabulary.js";
import { hatch, type Line, type Point, type Rect, type Region } from "../geometry/index.js";
export { Repeat } from "./repeat.js";

type SVGProps = Omit<Props<"svg">, "width" | "height" | "viewBox" | "xmlns" | "x" | "y"> & { canvas: Canvas } & Pick<
    RenderOptions,
    "extensions"
  >;

export function SVG({ canvas, extensions, ...props }: SVGProps): ElementNode {
  for (const name of ["width", "height", "viewBox", "xmlns", "x", "y"]) {
    if (Object.hasOwn(props, name)) throw new TypeError(`Set ${name} through Canvas.`);
  }
  const { x, y, width, height } = canvas.bleed;
  const root = element("svg", {
    xmlns: "http://www.w3.org/2000/svg",
    width: `${width}${canvas.unit}`,
    height: `${height}${canvas.unit}`,
    viewBox: [x, y, width, height],
    ...props,
  });
  const node = extensions ? Object.freeze({ ...root, extensions: Object.freeze([...extensions]) }) : root;
  sheets.set(node, canvas);
  return node;
}

export type HostViewport = Readonly<{ width: number; height: number; unit: Unit }>;

function size(value: unknown, axis: "width" | "height", host?: HostViewport): [number, Unit] {
  if (value === undefined) return host ? [host[axis], host.unit] : [axis === "width" ? 300 : 150, "px"];
  if (typeof value !== "string") throw new TypeError("Invalid SVG length.");
  if (value.endsWith("%")) {
    if (!host) throw new TypeError("A host viewport is required.");
    return [(parseFloat(value) / 100) * host[axis], host.unit];
  }
  const unit = value.slice(-2);
  return [parseFloat(value), unit === "mm" || unit === "cm" || unit === "in" || unit === "pt" ? unit : "px"];
}

export function canvasOf(root: ElementNode, host?: HostViewport): Canvas {
  const canvas = sheets.get(authoredRoot(root));
  if (!canvas && imported.has(root)) {
    const [width, unit] = size(root.attrs.width, "width", host);
    const [height, other] = size(root.attrs.height, "height", host);
    return Canvas({ width, height: convertUnit(height, other, unit), unit });
  }
  if (!canvas) throw new TypeError("Expected an SVG component.");
  return canvas;
}

export function isDrawing(value: unknown): value is Document {
  const root = Array.isArray(value) ? value.at(-1) : value;
  return (
    !!root && typeof root === "object" && (sheets.has(authoredRoot(root)) || (root.tag === "svg" && imported.has(root)))
  );
}

export function Layer({
  name,
  locked,
  ...props
}: Props<"g"> & { id: string; name?: string; locked?: boolean }): ElementNode {
  const layer = Object.freeze({ ...(name && { name }), ...(locked && { locked }) });
  return Object.freeze({ ...element("g", props), layer });
}

type PathProps = Omit<Props<"path">, "d"> & { line: Line };
export function Path({ line: { from, to }, ...props }: PathProps): ElementNode {
  return element("path", { ...props, d: `M ${from.x} ${from.y} L ${to.x} ${to.y}` });
}

type HatchProps = Omit<PathProps, "line" | "id"> & { angle: number; step: number; origin?: Point; limit?: number } & (
    | { box: Rect; region?: never }
    | { region: Region; box?: never }
  );
export function Hatch({ box, region, angle, step, origin, limit, ...props }: HatchProps): readonly ElementNode[] {
  return Object.freeze(hatch(region ?? box, angle, step, origin, limit).map((line) => Path({ ...props, line })));
}

type TileProps = {
  href: string;
  x?: number;
  y?: number;
  rows?: number;
  cols?: number;
  dx?: number;
  dy?: number;
  id?: (row: number, col: number) => string;
};
function classes(axis: string, index: number, total: number): string[] {
  const prefix = `tile-${axis}-`;
  return [prefix + index, ...(index === 1 ? [prefix + "first"] : []), ...(index === total ? [prefix + "last"] : [])];
}
export function Tile({
  href,
  x = 0,
  y = 0,
  rows = 1,
  cols = 1,
  dx = 0,
  dy = 0,
  id,
}: TileProps): readonly ElementNode[] {
  if (
    !Number.isSafeInteger(rows) ||
    !Number.isSafeInteger(cols) ||
    rows <= 0 ||
    cols <= 0 ||
    !Number.isSafeInteger(rows * cols) ||
    !Number.isFinite(x + (cols - 1) * dx) ||
    !Number.isFinite(y + (rows - 1) * dy)
  )
    throw new RangeError("Invalid tile dimensions.");
  return Object.freeze(
    Array.from({ length: rows * cols }, (_, i) => {
      const row = Math.floor(i / cols) + 1,
        col = (i % cols) + 1;
      return element("use", {
        href,
        id: id?.(row, col),
        class: [...classes("row", row, rows), ...classes("col", col, cols)],
        x: col === 1 && x === 0 ? undefined : x + (col - 1) * dx,
        y: row === 1 && y === 0 ? undefined : y + (row - 1) * dy,
      });
    }),
  );
}
