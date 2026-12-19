import { decimal, length, list } from "./number.js";
import { declarations, paint, type Rule } from "./style.js";
import { attribute, tagName, type Tag } from "./vocabulary.js";
import { sources, type Document, type ElementNode, type NodeMeta, type VNode } from "./vnode.js";

type Leaf = Extract<VNode, { text: string }>;
export type Occurrence = {
  kind: "element";
  tag: Tag;
  attrs: Record<string, string>;
  children: (Leaf | Occurrence)[];
  meta: NodeMeta;
};
export type PreRender = {
  precision: number;
  prolog: Leaf[];
  root: Occurrence;
  original: ElementNode;
  ids: Map<string, Occurrence>;
  rules: Rule[];
};

function resolve(name: string, scope: string[]): string {
  let index = scope.length;
  const relative = name.startsWith("./") || name.startsWith("../");
  if (name.startsWith("./")) name = name.slice(2);
  else
    while (name.startsWith("../")) {
      name = name.slice(3);
      if (--index < 0) throw new TypeError("ID scope escapes the document.");
    }
  if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(name)) throw new TypeError(`Invalid ID ${name}.`);
  return relative && index ? scope[index - 1] + "_" + name : name;
}

function xml(text: string): string {
  if (typeof text !== "string" || /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(text))
    throw new TypeError("Invalid XML text.");
  return text;
}

function leaf(node: Leaf): Leaf {
  const text = xml(node.text);
  if (node.kind === "comment" && (text.includes("--") || text.endsWith("-")))
    throw new TypeError("Invalid XML comment.");
  if (node.kind === "cdata" && text.includes("]]>")) throw new TypeError("Invalid CDATA.");
  if (node.kind === "xml-decl" && !/^version="1\.0"(?: standalone="(?:yes|no)")?$/.test(text))
    throw new TypeError("Invalid XML declaration.");
  return node;
}

function format(tag: Tag, key: string, value: unknown, scope: string[], precision: number): string {
  const kind = attribute(tag, key);
  if (!kind) throw new TypeError(`Unknown attribute ${key} on <${tag}>.`);
  if (kind === "length") {
    const text = length(value, precision);
    if (["width", "height", "r", "rx", "ry", "stroke-width"].includes(key) && parseFloat(String(value)) < 0)
      throw new RangeError(`Negative ${key}.`);
    return text;
  }
  if (kind === "list") {
    const text = list(value, precision);
    const count = text.split(/[ ,]/).length;
    if ((key === "viewBox" && count !== 4) || (key === "points" && count % 2)) throw new TypeError(`Invalid ${key}.`);
    return text;
  }
  if (kind === "number" && typeof value === "number") return decimal(value, precision);
  if (kind === "class" && Array.isArray(value))
    value = value.filter((item) => item !== false && item != null).join(" ");
  if (typeof value !== "string" || kind === "number") throw new TypeError(`Invalid ${key} value.`);
  if (kind === "paint") return paint(value);
  if (key === "id") return resolve(value, scope);
  if (key === "href" || key === "xlink:href") {
    if (!value.startsWith("#")) throw new TypeError("Expected a local reference.");
    return "#" + resolve(value.slice(1), scope);
  }
  if (key === "mask") {
    if (!value.startsWith("url(#") || !value.endsWith(")")) throw new TypeError("Expected a mask reference.");
    return "url(#" + resolve(value.slice(5, -1), scope) + ")";
  }
  if (
    (key === "xmlns" && value !== "http://www.w3.org/2000/svg") ||
    (key === "xmlns:xlink" && value !== "http://www.w3.org/1999/xlink") ||
    (key.startsWith("xmlns:") && (!value || /\s/.test(value) || /^xmlns:xml/i.test(key)))
  )
    throw new TypeError(`Invalid ${key} namespace.`);
  return xml(value);
}

function accepts(tag: Tag, child: string): boolean {
  if (tag === "title" || tag === "desc") return false;
  if (child === "title" || child === "desc") return true;
  if (tag === "text" || tag === "tspan") return child === "tspan";
  return child !== "tspan" && ["svg", "g", "defs", "symbol", "mask"].includes(tag);
}

function checkReferences(root: Occurrence, ids: Map<string, Occurrence>): void {
  const active = new Set<Occurrence>();
  const done = new Set<Occurrence>();
  function visit(node: Occurrence): void {
    if (active.has(node)) throw new TypeError("Cyclic SVG reference.");
    if (done.has(node)) return;
    active.add(node);
    const { tag, attrs, children } = node;
    const fills = new Set<boolean | "mixed">();
    if (["rect", "circle", "ellipse", "polygon"].includes(tag)) fills.add(true);
    if (["line", "polyline"].includes(tag)) fills.add(false);
    for (const child of children) {
      if (child.kind !== "element") continue;
      visit(child);
      if (!["defs", "mask", "symbol"].includes(child.tag) && child.meta.fillable !== undefined)
        fills.add(child.meta.fillable);
    }
    const href = attrs.href ?? attrs["xlink:href"];
    if (tag === "use" && !href) throw new TypeError("Missing use reference.");
    for (const ref of [attrs.href, attrs["xlink:href"], attrs.mask?.slice(4, -1)]) {
      if (!ref) continue;
      const target = ids.get(ref.slice(1));
      if (!target) throw new TypeError(`Unresolved reference ${ref}.`);
      if (attrs.mask && target.tag !== "mask" && ref === attrs.mask.slice(4, -1))
        throw new TypeError("Expected a mask.");
      visit(target);
      if (ref === href && target.meta.fillable !== undefined) fills.add(target.meta.fillable);
    }
    const [fillable] = fills;
    if (fillable !== undefined) node.meta = { ...node.meta, fillable: fills.size > 1 ? "mixed" : fillable };
    active.delete(node);
    done.add(node);
  }
  visit(root);
}

export function preRender(document: Document, { precision = 4 }: { precision?: number } = {}): PreRender {
  if (!Number.isInteger(precision) || precision < 0 || precision > 100)
    throw new RangeError("Precision must be an integer from 0 to 100.");
  const nodes = "kind" in document ? [document] : document;
  const original = nodes.at(-1);
  if (original?.kind !== "element" || original.tag !== "svg") throw new TypeError("Expected one SVG root.");
  const prolog = nodes.slice(0, -1).map((node, i) => {
    if (node.kind !== "comment" && !(node.kind === "xml-decl" && i === 0))
      throw new TypeError("Invalid document prolog.");
    return leaf(node);
  });
  const ids = new Map<string, Occurrence>();
  const rules: Rule[] = [];
  const xlink = original.attrs["xmlns:xlink"];
  function visit(node: ElementNode, scope: string[], path: string): Occurrence {
    const { tag } = node;
    if (!tagName(tag)) throw new TypeError(`Unsupported SVG element <${tag}>.`);
    const attrs: Record<string, string> = {};
    for (const [key, value] of Object.entries(node.attrs)) {
      if (key === "xlink:href" && !xlink) throw new TypeError("Declare xmlns:xlink on the root.");
      attrs[key] = format(tag, key, value, scope, precision);
    }
    const { id } = attrs;
    const stableKey = id ? "#" + id : path;
    if (id) scope = [...scope, id];
    const source = sources.get(node);
    const result: Occurrence = {
      kind: "element",
      tag,
      attrs,
      children: [],
      meta: { stableKey, origin: "authored", ...(source && { source }) },
    };
    if (id) {
      if (ids.has(id)) throw new TypeError(`Duplicate ID ${id}.`);
      ids.set(id, result);
    }
    const counts = new Map<string, number>();
    for (const child of node.children)
      if (child.kind === "element") counts.set(child.tag, (counts.get(child.tag) ?? 0) + 1);
    const seen = new Map<string, number>();
    for (const child of node.children) {
      if (child.kind === "style") {
        if (!accepts(tag, "style")) throw new TypeError(`Cannot put Style in <${tag}>.`);
        for (let [selector, block] of Object.entries(child.attrs)) {
          if (selector.startsWith("#")) selector = "#" + resolve(selector.slice(1), scope);
          else if (selector !== "*" && !tagName(selector) && !/^\.[A-Za-z_][\w-]*$/.test(selector))
            throw new TypeError(`Unsupported selector ${selector}.`);
          rules.push({ selector, declarations: declarations(block, precision) });
        }
      } else if (child.kind === "element") {
        if (!accepts(tag, child.tag)) throw new TypeError(`Cannot put <${child.tag}> in <${tag}>.`);
        const index = seen.get(child.tag) ?? 0;
        seen.set(child.tag, index + 1);
        result.children.push(
          visit(child, scope, stableKey + "/" + child.tag + (counts.get(child.tag) === 1 ? "" : `[${index}]`)),
        );
      } else {
        if (
          child.kind === "xml-decl" ||
          (!["title", "desc", "text", "tspan"].includes(tag) && child.kind !== "comment" && child.text.trim())
        )
          throw new TypeError(`Invalid content in <${tag}>.`);
        result.children.push(leaf(child));
      }
    }
    return result;
  }
  const root = visit(original, [], "/svg");
  checkReferences(root, ids);
  return { precision, prolog, original, root, ids, rules };
}
