import * as G from "@roktas/sumi/geometry"

const from = { x: 0, y: 0 }
const to = { x: 7.3, y: 11.7 }
const line = { from, to }
const arc: G.Arc = { kind: "arc", rx: 20, ry: 10, angle: 25, large: false, sweep: true }
const path = G.path(from).cubic({ x: 10, y: 30 }, { x: 20, y: -30 }, { x: 30, y: 0 })
const segment = G.segment(line)
if (segment.length !== G.distance(from, to)) throw new Error("Segment and distance disagree.")
export const measurements = {
  segment,
  arc: G.arc(from, to, arc),
  length: G.path(from).arc(to, arc).length(),
  nearest: G.path(from)
    .arc({ x: 10, y: 0 }, { ...arc, rx: 1e18, ry: 1e18, angle: 0 })
    .nearest({ x: 5, y: 1 }),
  sweep: G.sweep({ center: from, rx: 10, ry: 5 }, 27, 3),
  pitch: G.pitch([line, { from: { x: 1, y: 0 }, to: { x: 8.3, y: 11.7 } }]),
  ticks: path.transform(G.scale(1, -1)).ticks({ step: 10, length: 3 }),
}
