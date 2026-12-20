const center = { x: 75, y: 75 }
const degrees = Ruler(180, 1, 10)
function ticks(angles: readonly number[], length: number) {
  return angles.map((angle) => <path d={`M5 75h${length}`} transform={Rotate(angle, center)} />)
}
export default (
  <SVG size={[150, 85]}>
    <g fill="none" stroke="black" stroke-width={0.2}>
      <path d="M5 75 A70 70 0 0 1 145 75" />
      <path d="M5 75h140" />
      {ticks(
        degrees.minor.filter((a) => a % 5 !== 0),
        2,
      )}
      {ticks(
        degrees.minor.filter((a) => a % 10 === 5),
        4,
      )}
      {ticks(degrees.major, 6)}
      <path d="M73 75h4" />
      <path d="M75 73v4" />
    </g>
    <g fill="black" font-family="monospace" font-size="2.5pt" text-anchor="middle">
      {degrees.major.slice(1, -1).map((angle) => (
        <g transform={Rotate(angle, center)}>
          <text x={18} y={75} dy={1} transform={Rotate(-angle, { x: 18, y: 75 })}>
            {angle}
          </text>
        </g>
      ))}
    </g>
  </SVG>
)
