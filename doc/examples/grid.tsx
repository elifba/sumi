const cols = 9
const rows = 4
const size = 20
const colors = ["#FF6961", "#77DD77", "#FFD700"] as const
const canvas = Canvas({ width: cols * size, height: rows * size, unit: "px" })

export default (
  <SVG canvas={canvas} stroke="white">
    <Repeat n={cols}>
      {(col) => (
        <Repeat n={rows}>
          {(row) => (
            <rect
              x={col * size}
              y={row * size}
              width={size}
              height={size}
              rx={size / 10}
              fill={colors[(col + row) % colors.length] ?? colors[0]}
            />
          )}
        </Repeat>
      )}
    </Repeat>
  </SVG>
)
