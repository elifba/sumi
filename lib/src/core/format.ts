import type { RenderOptions } from "./extension.js";
import { preRender, type Occurrence, type PreRender } from "./normalize.js";
import type { Document } from "./vnode.js";

function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\r", "&#13;");
}

function attributes(attrs: Occurrence["attrs"]): string[] {
  const keys = Object.keys(attrs);
  const priority = [
    "xmlns",
    ...keys.filter((key) => key.startsWith("xmlns:")).toSorted(),
    "id",
    "href",
    "xlink:href",
    "class",
  ];
  return [...priority, ...keys.filter((key) => !priority.includes(key))].flatMap((key) => {
    const value = attrs[key];
    return value === undefined
      ? []
      : [key + '="' + escape(value).replaceAll('"', "&quot;").replaceAll("\n", "&#10;").replaceAll("\t", "&#9;") + '"'];
  });
}

function stylesheet(rules: PreRender["rules"]): string {
  const lines = ["  <style>"];
  for (const { selector, declarations } of rules) {
    lines.push("    " + selector + " {");
    for (const [name, value] of Object.entries(declarations)) lines.push(`      ${name}: ${escape(value)};`);
    lines.push("    }");
  }
  return [...lines, "  </style>"].join("\n");
}

function render(
  node: Occurrence["children"][number],
  indent: string,
  preserve: boolean,
  rules: PreRender["rules"],
): string {
  if (node.kind === "text") return indent + escape(node.text);
  if (node.kind === "comment") return indent + "<!--" + node.text + "-->";
  if (node.kind === "cdata") return indent + "<![CDATA[" + node.text + "]]>";
  if (node.kind === "xml-decl") return "<?xml " + node.text + "?>";
  if (node.kind !== "element") throw new TypeError("Invalid node.");
  const { tag, attrs, children } = node;
  const start = indent + "<" + tag;
  const end = children.length || rules.length ? ">" : "/>";
  const parts = attributes(attrs);
  let open = [start, ...parts].join(" ") + end;
  if (parts.length && [...open].length > 120)
    open = [start, ...parts.map((s) => indent + "  " + s), indent + end].join("\n");
  if (end === "/>") return open;
  const inline =
    preserve ||
    attrs["xml:space"] === "preserve" ||
    tag === "text" ||
    tag === "tspan" ||
    children.some((child) => child.kind === "text" || child.kind === "cdata");
  const lines: string[] = [];
  const prefix = inline ? "" : indent + "  ";
  const body = [...children];
  if (!indent && !preserve && tag === "svg") {
    for (const name of ["title", "desc", "metadata", "defs"]) {
      for (const child of children) {
        if (child.kind === "element" && child.tag === name) {
          lines.push(render(child, prefix, inline, []));
          body.splice(body.indexOf(child), 1);
        }
      }
    }
    if (rules.length) lines.push(stylesheet(rules));
  }
  for (const child of body) lines.push(render(child, prefix, inline, []));
  return [open, ...lines, (inline ? "" : indent) + "</" + tag + ">"].join(inline ? "" : "\n");
}

export function renderSVG(document: Document, options?: RenderOptions): PreRender & { svg: string } {
  const tree = preRender(document, options);
  const lines = tree.prolog.map((node) => render(node, "", false, []));
  lines.push(render(tree.root, "", false, tree.rules));
  return { ...tree, svg: lines.join("\n") + "\n" };
}

export function exportSVG(document: Document, options?: RenderOptions): string {
  return renderSVG(document, options).svg;
}
