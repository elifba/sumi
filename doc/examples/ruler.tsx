const width = 150
const height = 20
const ruler = Ruler(width, 1, 10)
const majors = ruler.major.slice(1, -1)

function ticks(x: number, length: number) {
  return (
    <>
      <path d={`M${x} 0v${length}`} />
      <path d={`M${x} ${height}v-${length}`} />
    </>
  )
}
export default (
  <SVG size={[170, 30]} margin={[5, 10]} shape-rendering="geometricPrecision">
    <g id="ruler" stroke="black" stroke-width={0.15} fill="none">
      <rect id="frame" width={width} height={height} />
      <Layer id="minors">{ruler.minor.filter((x) => x % 5 !== 0).map((x) => ticks(x, 2))}</Layer>
      <Layer id="halves">{ruler.minor.filter((x) => x % 10 === 5).map((x) => ticks(x, 4))}</Layer>
      <Layer id="majors" stroke-width={0.3}>
        {majors.map((x) => ticks(x, 6))}
      </Layer>
      <Layer id="labels" stroke="none" fill="black" font-size="3pt" font-family="monospace" text-anchor="middle">
        {majors.map((x) => (
          <text x={x} y={11.5}>
            {x / 10}
          </text>
        ))}
      </Layer>
    </g>
  </SVG>
)
