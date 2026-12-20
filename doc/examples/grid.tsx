const cols = 9
const rows = 4
const side = 20
const colors = ["#FF6961", "#77DD77", "#FFD700"] as const

function cell(col: number, row: number) {
  const fill = colors[(col + row) % colors.length] ?? colors[0]
  return <rect x={col * side} y={row * side} width={side} height={side} rx={side / 10} fill={fill} />
}

export default (
  <SVG size={[cols * side, rows * side]} unit="px" stroke="white">
    <Repeat nx={cols} ny={rows}>
      {cell}
    </Repeat>
  </SVG>
)
