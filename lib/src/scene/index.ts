import type { Canvas } from "../canvas/index.js";
import { decimal, presentation, type Occurrence, type PreRender } from "../core/index.js";

declare const crypto: { subtle: { digest(name: string, data: Uint8Array): Promise<ArrayBuffer> } };
declare const TextEncoder: new () => { encode(text: string): Uint8Array };

type JSONValue = string | number | boolean | null | readonly JSONValue[] | { readonly [key: string]: JSONValue };

function canonical(value: JSONValue): string {
  if (typeof value === "number" && !Number.isFinite(value)) throw new TypeError("Expected a finite number.");
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const pairs = Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return "{" + pairs.map(([key, item]) => JSON.stringify(key) + ":" + canonical(item)).join(",") + "}";
}

export async function hash(value: JSONValue): Promise<string> {
  const data = new TextEncoder().encode(canonical(value));
  const result = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(result), (n) => n.toString(16).padStart(2, "0")).join("");
}

type Appearance = Record<string, string>;
function appearance(node: Occurrence, parent: Appearance, rules: PreRender["rules"]): Appearance {
  const { display: _display, opacity: _opacity, ...inherited } = parent;
  const result: Appearance = inherited;
  for (const [key, value] of Object.entries(node.attrs)) if (Object.hasOwn(presentation, key)) result[key] = value;
  const classes = node.attrs.class?.split(/\s+/) ?? [];
  for (const { selector, declarations } of rules) {
    if (
      selector === "*" ||
      selector === node.tag ||
      (selector.startsWith(".") && classes.includes(selector.slice(1))) ||
      (node.attrs.id && selector === "#" + node.attrs.id)
    )
      Object.assign(result, declarations);
  }
  return result;
}

function specificity(selector: string): number {
  return selector.startsWith("#") ? 3 : selector.startsWith(".") ? 2 : selector === "*" ? 0 : 1;
}

export async function hashes(tree: PreRender, canvas: Canvas): Promise<{ geometryHash: string; styleHash: string }> {
  const { precision, ids } = tree;
  const rules = tree.rules.toSorted((a, b) => specificity(a.selector) - specificity(b.selector));
  const styles: Appearance[] = [];
  const inherited = new Map<Occurrence, Appearance>();
  function collect(node: Occurrence, parent: Appearance): void {
    inherited.set(node, parent);
    const colors = appearance(node, parent, rules);
    for (const child of node.children) if (child.kind === "element") collect(child, colors);
  }
  collect(tree.root, {});
  function project(node: Occurrence, parent: Appearance): JSONValue {
    const { tag, attrs } = node;
    const geometry: Record<string, string> = {};
    for (const [key, value] of Object.entries(attrs)) {
      if (
        !Object.hasOwn(presentation, key) &&
        !key.startsWith("xmlns:") &&
        !["class", "id", "href", "xlink:href", "mask", "xmlns"].includes(key)
      )
        geometry[key] = value;
    }
    const colors = appearance(node, parent, rules);
    styles.push(colors);
    const children: JSONValue[] = [];
    for (const child of node.children) {
      if (child.kind === "element") {
        if (!["defs", "title", "desc", "mask", "symbol"].includes(child.tag)) children.push(project(child, colors));
      } else if ((tag === "text" || tag === "tspan") && (child.kind === "text" || child.kind === "cdata"))
        children.push(child.text);
    }
    const reference = attrs.href ?? attrs["xlink:href"];
    if (reference) {
      const target = ids.get(reference.slice(1));
      if (target) children.push(project(target, colors));
    }
    if (attrs.mask) {
      const target = ids.get(attrs.mask.slice(5, -1));
      if (target) children.push(project(target, inherited.get(target) ?? {}));
    }
    return [tag, geometry, children];
  }
  const boxes = [canvas.inner, canvas.trim, canvas.bleed].map(({ x, y, width, height }) =>
    [x, y, width, height].map((n) => Number(decimal(n, precision))),
  );
  const geometry = [canvas.unit, boxes, project(tree.root, {})];
  return {
    geometryHash: await hash([1, "geometry", precision, geometry]),
    styleHash: await hash([1, "style", precision, styles]),
  };
}
