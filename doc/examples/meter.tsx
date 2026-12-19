const count = 10
const lit = 7
const width = 10
const gap = 2
const margin = 5
const span = count * width + (count - 1) * gap + 2 * margin

export default (
  <SVG canvas={Canvas({ width: span, height: 30, unit: "px" })}>
    <rect x={2} y={2} width={span - 4} height={26} rx={4} fill="none" stroke="#666" />
    <defs>
      <rect id="led" y={5} width={width} height={20} rx={3} fill="green" />
    </defs>
    <Repeat n={count}>
      {(i) => <use href="#led" x={margin + i * (width + gap)} fill-opacity={i < lit ? 1 : 0.3} />}
    </Repeat>
  </SVG>
)
