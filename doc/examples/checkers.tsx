const side = 100
const margin = 50
const count = 8
const board = side * count
const size = board + 2 * margin

function cell(col: number, row: number) {
  return (
    <rect
      x={margin + col * side}
      y={margin + row * side}
      width={side}
      height={side}
      fill={(row + col) % 2 ? "#d4a76f" : "#6a3f2b"}
      stroke="white"
    />
  )
}

function pieces(row: number) {
  const offset = margin + side / 2
  return (
    <Repeat n={count / 2}>
      {(i) => (
        <circle
          cx={offset + (2 * i + 1 - (row % 2)) * side}
          cy={offset + row * side}
          r={40}
          fill={row < 2 ? "#333" : "#f5f5f5"}
          filter="drop-shadow(8px 8px 8px rgba(0, 0, 0, 0.5))"
        />
      )}
    </Repeat>
  )
}

export default (
  <SVG size={size} unit="px">
    <rect width={size} height={size} fill="#d1bfa7" stroke="#6a3f2b" />
    <rect x={margin} y={margin} width={board} height={board} fill="#6a3f2b" stroke="#6a3f2b" stroke-width={35} />
    <Repeat nx={count} ny={count}>
      {cell}
    </Repeat>
    {[0, 1, 6, 7].map(pieces)}
  </SVG>
)
