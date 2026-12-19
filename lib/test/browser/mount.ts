import { Canvas, SVG, Style, XMLDecl, element } from "moyo";
import { mountVNode } from "moyo/dom";
import { evaluate } from "moyo/derender";

function host() {
  return document.body.appendChild(document.createElement("div"));
}

export function mounts() {
  const rib = element("circle", { id: "./rib", class: "mark", r: 1 });
  function draw(fill: string, width: number) {
    return [
      XMLDecl({}),
      SVG({
        canvas: Canvas({ width: 40, height: 20, unit: "mm" }),
        children: [
          Style({ rules: { ".mark": { fill } } }),
          element("g", { id: "left", children: rib }),
          element("use", { id: "copy", href: "#bar" }),
          element("defs", { children: element("rect", { id: "bar", width, height: 1 }) }),
          element("g", { id: "right", children: rib }),
        ],
      }),
    ];
  }
  const first = host();
  const a = mountVNode(draw("red", 5), first);
  const b = mountVNode(draw("blue", 9), host());
  const samples = [a, b].map(({ root, meta }) => {
    const circles = Array.from(root.querySelectorAll("circle"));
    const copy = root.querySelector("use");
    if (!copy || !circles[0]) throw new Error("Missing placement or mark.");
    return {
      fill: getComputedStyle(circles[0]).fill,
      keys: [...circles, copy].map((e) => meta.get(e)?.stableKey),
      width: copy.getBBox().width,
      isolated: ![a, b].some((other) => other.meta !== meta && other.meta.has(copy)),
    };
  });
  let rejected = false;
  try {
    mountVNode([element("g", {}), element("svg", {})], first);
  } catch (error) {
    rejected = error instanceof TypeError && a.root.isConnected;
  }
  const next = mountVNode(evaluate('<svg><text id="line">A</text></svg>'), first);
  const line = next.root.querySelector("text");
  return { samples, rejected, replaced: !a.root.isConnected, origin: line && next.meta.get(line)?.origin };
}
