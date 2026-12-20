const count = 10
const lit = 7
const width = 10
const margin = 5
const pitch = width + 2
const span = width + (count - 1) * pitch + 2 * margin

export default (
  <SVG size={[span, 30]} unit="px">
    <rect x={2} y={2} width={span - 4} height={26} rx={4} fill="none" stroke="#666" />
    <Tile.X def="led" n={count} x={margin} d={pitch} fill-opacity={({ col }) => (col <= lit ? 1 : 0.3)}>
      <rect y={5} width={width} height={20} rx={3} fill="green" />
    </Tile.X>
  </SVG>
)
