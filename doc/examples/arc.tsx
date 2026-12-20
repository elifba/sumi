import { curveBounds, curveLength, apply, rotate } from "@roktas/sumi/geometry"

const center = { x: 75, y: 50 }
const ellipse = { kind: "arc", rx: 70, ry: 40, angle: -15 } as const
const route = { ...ellipse, large: true, sweep: true }
const remainder = { ...ellipse, large: false, sweep: false }
function at(degrees: number) {
  const radians = (degrees * Math.PI) / 180
  const { x, y } = apply(rotate(ellipse.angle), {
    x: ellipse.rx * Math.cos(radians),
    y: ellipse.ry * Math.sin(radians),
  })
  return place(center, x, y)
}
const from = at(180)
const to = at(390)
function arc(curve: typeof route) {
  return `M${from.x} ${from.y} A${curve.rx} ${curve.ry} ${curve.angle} ${Number(curve.large)} ${Number(curve.sweep)} ${to.x} ${to.y}`
}
export default (
  <SVG size={[150, 100]} shape-rendering="crispEdges">
    <g fill="none" stroke="slategray" stroke-width={0.3} stroke-dasharray="2 2">
      <path id="arc-remainder" d={arc(remainder)} />
      <rect {...curveBounds(from, to, route)} />
    </g>
    <path id="arc-route" d={arc(route)} fill="none" stroke="purple" stroke-width={1} />
    <g font-family="monospace" font-size={5} text-anchor="middle">
      <text dy={7}>
        <textPath href="#arc-route" startOffset="50%">
          {curveLength(from, to, route)?.toFixed(1)}
        </textPath>
      </text>
      <text dy={-4} fill="slategray">
        <textPath href="#arc-remainder" startOffset="50%">
          {curveLength(from, to, remainder)?.toFixed(1)}
        </textPath>
      </text>
    </g>
    {[from, to].map((p) => (
      <circle cx={p.x} cy={p.y} r={1.5} fill="purple" />
    ))}
    <circle cx={center.x} cy={center.y} r={1} />
  </SVG>
)
