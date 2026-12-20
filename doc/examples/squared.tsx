export function Squares({ grid }: { grid: Grid }) {
  return (
    <Layer id="Squares">
      <Path lines={grid.minor.horizontal} class="rule minor horizontal" />
      <Path lines={grid.minor.vertical} class="rule minor vertical" />
      <Path lines={grid.major.horizontal} class="rule major horizontal" />
      <Path lines={grid.major.vertical} class="rule major vertical" />
    </Layer>
  )
}
export const rules = {
  ".major": { fill: "none", stroke: "blue", strokeWidth: 0.4 },
  ".minor": { fill: "none", stroke: "magenta", strokeWidth: 0.12 },
}
export const params = {
  cols: int(15, [5, 30]),
  rows: int(10, [5, 30]),
  step: int(5, [2, 5]),
  unit: mm(6, [3, 12]),
  frameWidth: mm(0.6, [0.1, 1.2]),
}

export default SVG(
  {
    params,
    size: (p) => [p.cols * p.unit, p.rows * p.unit],
    "shape-rendering": "geometricPrecision",
    style: { ink: color("blue") },
  },
  (p, s, { canvas, stroke }) => (
    <Layer id="Guides">
      <Style rules={rules} />
      <rect width="100%" height="100%" fill="white" />
      <Squares grid={Grid(canvas.inner, p.unit, p.step)} />
      <rect {...inset(canvas.inner, p.frameWidth / 2)} fill="none" stroke={s.ink} stroke-width={stroke.frameWidth} />
    </Layer>
  ),
)
