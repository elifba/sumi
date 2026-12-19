import {
  renderSVG,
  type Document,
  type NodeMeta,
  type Occurrence,
  type PreRender,
  type RenderOptions,
} from "moyo/core";

export { enrichWithDOM } from "./measure.js";

export type Mount = Readonly<{
  root: SVGSVGElement;
  meta: WeakMap<SVGElement, NodeMeta>;
  tree: PreRender;
  extensions?: NonNullable<RenderOptions["extensions"]>;
}>;

const mounted = new WeakMap<HTMLElement, SVGSVGElement>();

export function mountVNode(input: Document, host: HTMLElement, options?: RenderOptions): Mount {
  const tree = renderSVG(input, options);
  const document = host.ownerDocument;
  const view = document.defaultView;
  if (!view) throw new TypeError("Expected a browser document.");
  const source = tree.svg.replace(/^<\?xml .*?\?>/, "");
  const xml = new view.DOMParser().parseFromString(
    '<svg xmlns="http://www.w3.org/2000/svg">' + source + "</svg>",
    "image/svg+xml",
  );
  const svg = xml.documentElement.firstElementChild;
  if (!svg || xml.querySelector("parsererror")) throw new TypeError("Invalid SVG document.");
  const root = document.importNode(svg, true);
  if (!(root instanceof view.SVGSVGElement)) throw new TypeError("Expected an SVG root.");

  const meta = new WeakMap<SVGElement, NodeMeta>();
  const { SVGElement } = view;
  function bind(node: Occurrence, element: Element): void {
    if (element instanceof SVGElement) meta.set(element, node.meta);
    // Serialization hoists definitions and inserts CSS, preserving order within each tag.
    const groups = new Map<string, Occurrence[]>();
    for (const child of node.children) {
      if (child.kind !== "element") continue;
      const group = groups.get(child.tag) ?? [];
      group.push(child);
      groups.set(child.tag, group);
    }
    for (let child = element.lastElementChild; child; child = child.previousElementSibling) {
      const match = groups.get(child.tagName)?.pop();
      if (match) bind(match, child);
    }
  }
  bind(tree.root, root);
  const previous = mounted.get(host);
  if (previous && previous.parentNode === host.shadowRoot) previous.replaceWith(root);
  else host.attachShadow({ mode: "open" }).append(root);
  mounted.set(host, root);
  return { root, meta, tree, ...(options?.extensions && { extensions: options.extensions }) };
}
