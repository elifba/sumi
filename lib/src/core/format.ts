import type { RenderOptions } from "./extension.js";
import { preRender, type Occurrence, type PreRender } from "./normalize.js";
import type { Document } from "./vnode.js";

function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\r", "&#13;");
}

function qualified(key: string): string {
  return key.includes(":") ? key.replace(":", "\0") : "\0" + key;
}
export function attributeOrder(attrs: Readonly<Record<string, unknown>>, imported: boolean): string[] {
  const keys = Object.keys(attrs);
  const priority = [
    "xmlns",
    ...keys.filter((key) => key.startsWith("xmlns:")).toSorted(),
    "id",
    "href",
    "xlink:href",
    "class",
  ];
  const rest = keys.filter((key) => !priority.includes(key));
  if (imported)
    rest.sort((a, b) => {
      return qualified(a) < qualified(b) ? -1 : qualified(a) > qualified(b) ? 1 : 0;
    });
  return [...priority.filter((key) => Object.hasOwn(attrs, key)), ...rest];
}

function attributes({ attrs, meta }: Occurrence): string[] {
  return attributeOrder(attrs, meta.origin === "derendered").flatMap((key) => {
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
  const parts = attributes(node);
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
  if (!indent && !preserve && tag === "svg" && node.meta.origin === "authored") {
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
