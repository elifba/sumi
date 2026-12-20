import { mountVNode } from "moyo/dom"
import { SVG, Tile, Repeat, mm, inspectScene, renderSVG, type Document } from "moyo"
import copperplate from "../../lib/test/consumer/copperplate.tsx"

const params = { radius: mm(1, [0.5, 2]) }
const dots = SVG({ size: 160, params }, ({ radius }) => (
  <Repeat nx={32} ny={32}>
    {(col, row) => <circle cx={2.5 + col * 5} cy={2.5 + row * 5} r={radius} fill="#314159" />}
  </Repeat>
))
const tiles = SVG({ size: 160, params }, ({ radius }) => (
  <Tile def="dot" nx={32} ny={32} d={5}>
    <circle cx={2.5} cy={2.5} r={radius} fill="#314159" />
  </Tile>
))

function measure(host: HTMLElement | undefined, name: string, draw: (step: number) => Document) {
  const samples = { drawing: [] as number[], svg: [] as number[], scene: [] as number[], total: [] as number[] }
  const expected = renderSVG(draw(0)).svg
  if (renderSVG(draw(1)).svg === expected) throw new Error(`${name} did not change.`)
  const frames = 120
  let nodes = 0
  for (let i = -30; i < frames; i++) {
    const start = performance.now()
    const doc = draw(Math.abs(i))
    const built = performance.now()
    const tree = host ? mountVNode(doc, host).tree : renderSVG(doc)
    const formatted = performance.now()
    const scene = inspectScene(tree)
    const end = performance.now()
    nodes = scene.nodes.length
    if (i < 0) continue
    samples.drawing.push(built - start)
    samples.svg.push(formatted - built)
    samples.scene.push(end - formatted)
    samples.total.push(end - start)
  }
  if (renderSVG(draw(0)).svg !== expected) throw new Error(`${name} changed with identical parameters.`)
  function report(data: number[]) {
    data.sort((a, b) => a - b)
    return [0.5, 0.95].map((q) => data[Math.ceil(frames * q) - 1]?.toFixed(3)).join("/")
  }
  return [name, nodes, ...Object.values(samples).map(report)].join(" ")
}

export function latency() {
  const host = typeof document === "undefined" ? undefined : document.body.appendChild(document.createElement("div"))
  return [
    `Drawing nodes TSX ${host ? "Mount" : "SVG"} Scene total (median/p95 ms)`,
    measure(host, "Copperplate", (i) => copperplate({ cols: 30, rows: 30, slant: 45 + i / 6 })),
    measure(host, "Repeat", (i) => dots({ radius: 0.5 + i / 80 })),
    measure(host, "Tile", (i) => tiles({ radius: 0.5 + i / 80 })),
  ].join("\n")
}
