import assert from "node:assert/strict"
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

function measure(name: string, draw: (step: number) => Document) {
  const samples = { drawing: [] as number[], svg: [] as number[], scene: [] as number[], total: [] as number[] }
  const expected = renderSVG(draw(0)).svg
  assert.notEqual(renderSVG(draw(1)).svg, expected)
  const frames = 120
  let nodes = 0
  for (let i = -30; i < frames; i++) {
    const start = performance.now()
    const doc = draw(Math.abs(i))
    const built = performance.now()
    const tree = renderSVG(doc)
    const formatted = performance.now()
    const scene = inspectScene(tree)
    const end = performance.now()
    if (i === 0) assert.equal(tree.svg, expected)
    nodes = scene.nodes.length
    if (i < 0) continue
    samples.drawing.push(built - start)
    samples.svg.push(formatted - built)
    samples.scene.push(end - formatted)
    samples.total.push(end - start)
  }
  function report(data: number[]) {
    data.sort((a, b) => a - b)
    return [0.5, 0.95].map((q) => data[Math.ceil(frames * q) - 1]?.toFixed(3)).join("/")
  }
  console.log(name, nodes, ...Object.values(samples).map(report))
}
console.log("Drawing nodes TSX SVG Scene total (median/p95 ms)")
measure("Copperplate", (i) => copperplate({ cols: 30, rows: 30, slant: 45 + i / 6 }))
measure("Repeat", (i) => dots({ radius: 0.5 + i / 80 }))
measure("Tile", (i) => tiles({ radius: 0.5 + i / 80 }))
