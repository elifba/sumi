import { SVG, Style, XMLDecl, Scene } from "@elifba/sumi"
import { Comment, element } from "@elifba/sumi/core"
import { enrichWithDOM, mountSVG } from "@elifba/sumi/dom"
import { parse } from "@elifba/sumi/derender"
import { decodeScene } from "@elifba/sumi/wire"
import { exportPNG } from "@elifba/sumi/export"

function host() {
  return document.body.appendChild(document.createElement("div"))
}

export async function measurements() {
  const input = parse(`<?xml version="1.0"?>
  <!-- <svg xmlns="ignored"> -->
  <svg width="200mm" height="100mm" viewBox="0 0 100 50" font-size="4" aria-label="Test xmlns=value">
    <defs>
      <text id="unit">mm</text>
      <clipPath id="window"><rect width="5" height="5"/></clipPath>
    </defs>
    <g id="group" transform="translate(2 3) scale(2)">
      <text id="label" x="5" y="12">Sumi</text>
    </g>
    <circle id="dot" cx="5" cy="8" r="1"/>
    <text id="tilted" transform="rotate(30)" y="10">A</text>
    <g clip-path="url(#window)"><text id="clipped" y="4">Clipped</text></g>
    <text id="outlined" stroke="red">Outline</text>
    <text id="line" y="15">A<tspan id="word">B</tspan></text>
    <text id="empty"/>
    <text id="invisible" fill="transparent">Invisible</text>
    <text id="alpha" fill="rgba(0,0,0,0)">Invisible</text>
    <text id="mixed" fill="none">A<tspan id="only" fill="blue">B</tspan><tspan display="none">C</tspan></text>
    <text id="filtered" y="24">Effect</text>
    <g id="shadowed" filter="drop-shadow(4px 0px 0px rgba(0, 0, 0, 1))"><rect x="14" y="6" width="4" height="4"/></g>
    <use id="copy" href="#unit" x="20" y="35"/>
  </svg>`)
  const target = host()
  target.style.transform = "scale(0.3)"
  const mount = mountSVG(input, target)
  const filtered = mount.root.querySelector<SVGTextElement>("#filtered")
  if (!filtered) throw new Error("Missing text.")
  filtered.style.filter = "blur(2px)"
  const scene = Scene(mount.tree)
  const before = scene.clearance("#label")
  const snapshot = await enrichWithDOM(scene, mount, { sourceSha256: "f".repeat(64), preview: exportPNG })
  target.style.display = "none"
  const hidden = await enrichWithDOM(scene, mount)
  target.style.display = "block"
  const rawPNG = await exportPNG(
    element("svg", {
      width: 10,
      height: 10,
      viewBox: "0 0 10 10",
      children: element("rect", { width: 10, height: 10, fill: "red" }),
    }),
  )
  if (rawPNG[0] !== 137 || rawPNG[1] !== 80 || rawPNG[2] !== 78 || rawPNG[3] !== 71)
    throw new Error("Expected PNG from namespace-free SVG document.")
  const local = mount.root.querySelector<SVGTextElement>("#label")?.getBBox()
  if (!local) throw new Error("Missing label.")
  const foreign = mountSVG(parse("<svg/>"), host())
  const mismatch = await enrichWithDOM(scene, foreign).then(
    () => false,
    (error) => error instanceof TypeError,
  )
  const pending = enrichWithDOM(scene, mount)
  const replacement = mountSVG(input, target)
  const disconnected = await pending.then(
    () => false,
    (error) => error instanceof TypeError,
  )
  const measuring = enrichWithDOM(scene, replacement, {
    preview: (document, options) => {
      mountSVG(input, target)
      return exportPNG(document, options)
    },
  })
  const stale = await measuring.then(
    () => false,
    (error) => error instanceof TypeError,
  )
  const shadowed = snapshot.nodes.find((node) => node.id === "shadowed")
  if (shadowed?.boundsKind.ink !== "unknown") throw new Error("Expected filtered container ink to stay unknown.")
  return {
    before,
    disconnected,
    hidden: hidden.nodes.find((node) => node.id === "label")?.boundsKind.geometry,
    after: scene.clearance("#label"),
    stale,
    mismatch,
    snapshot: decodeScene(JSON.parse(JSON.stringify(snapshot))),
    expected: { x: 4 + 4 * local.x, y: 6 + 4 * local.y, width: 4 * local.width, height: 4 * local.height },
  }
}

export function mounts() {
  const rib = element("circle", { id: "./rib", class: "mark", r: 1 })
  function draw(fill: string, width: number) {
    return SVG({ size: [40, 20], params: {}, prolog: [XMLDecl({}), Comment({ children: "sheet" })] }, () => [
      Style({ rules: { ".mark": { fill } } }),
      element("g", { id: "left", children: rib }),
      element("use", { id: "copy", href: "#bar" }),
      element("defs", { children: element("rect", { id: "bar", width, height: 1 }) }),
      element("g", { id: "right", children: rib }),
      element("title", { children: "A & B <C>" }),
    ])()
  }
  const first = host()
  first.attachShadow({ mode: "open" })
  mountSVG(draw("black", 2), first).root.remove()
  const a = mountSVG(draw("red", 5), first)
  const b = mountSVG(draw("blue", 9), host())
  if (
    a.root.ownerDocument !== first.ownerDocument ||
    first.shadowRoot?.childNodes.length !== 1 ||
    first.shadowRoot.firstChild !== a.root ||
    a.root.innerHTML.includes("<!--sheet-->")
  )
    throw new Error("The SVG prolog reached the mount.")
  if (
    Array.from(a.root.children, (node) => node.localName).join(" ") !== "title defs style g use g" ||
    a.root.firstElementChild?.textContent !== "A & B <C>" ||
    a.root.lookupNamespaceURI(null) !== "http://www.w3.org/2000/svg"
  )
    throw new Error("Invalid SVG content.")
  const linked = mountSVG(
    element("svg", {
      "xmlns:xlink": "http://www.w3.org/1999/xlink",
      children: [
        element("use", { "xlink:href": "#dot" }),
        Style({ rules: { circle: { fill: "blue" } } }),
        element("defs", { children: element("circle", { id: "dot", r: 2 }) }),
      ],
    }),
    host(),
  )
  const use = linked.root.querySelector("use")
  if (
    use?.getAttributeNS("http://www.w3.org/1999/xlink", "href") !== "#dot" ||
    linked.meta.get(use)?.stableKey !== "/svg/use"
  )
    throw new Error("Lost an XLink placement.")
  const samples = [a, b].map(({ root, meta }) => {
    const circles = Array.from(root.querySelectorAll("circle"))
    const copy = root.querySelector("use")
    if (!copy || !circles[0]) throw new Error("Missing placement or mark.")
    return {
      fill: getComputedStyle(circles[0]).fill,
      keys: [...circles, copy].map((e) => meta.get(e)?.stableKey),
      width: copy.getBBox().width,
      isolated: ![a, b].some((other) => other.meta !== meta && other.meta.has(copy)),
    }
  })
  let rejected = false
  try {
    mountSVG([element("g", {}), element("svg", {})], first)
  } catch (error) {
    rejected = error instanceof TypeError && a.root.isConnected
  }
  const next = mountSVG(parse('<svg><text id="line">A</text></svg>'), first)
  const line = next.root.querySelector("text")
  return { samples, rejected, replaced: !a.root.isConnected, origin: line && next.meta.get(line)?.origin }
}
