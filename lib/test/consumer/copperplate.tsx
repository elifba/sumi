import {
  Canvas,
  Grid,
  Hatch,
  Layer,
  Path,
  SVG,
  Tile,
  XMLDecl,
  drawing,
  geometric,
  inset,
  param,
  type Document,
} from "@elifba/sumi"

function Guides({ grid, slant, unit }: { grid: Grid; slant: number; unit: number }): Document {
  return (
    <>
      <Layer id="Slants">
        <defs>
          <g id="slant-row">
            <Hatch box={grid.row} angle={180 - slant} step={unit} class="angle slant" />
          </g>
        </defs>
        <Tile.Y href="#slant-row" n={grid.rows} d={grid.row.height} id={(row) => `slant-row-${row}`} />
      </Layer>
      <Layer id="Squares">
        {grid.minor.horizontal.map((line) => (
          <Path line={line} class="rule minor horizontal" />
        ))}
        {grid.minor.vertical.map((line) => (
          <Path line={line} class="rule minor vertical" />
        ))}
        {grid.major.horizontal.map((line) => (
          <Path line={line} class="rule major horizontal" />
        ))}
        {grid.major.vertical.map((line) => (
          <Path line={line} class="rule major vertical" />
        ))}
      </Layer>
    </>
  )
}

export default drawing({
  params: {
    cols: param.int(15, [5, 30]),
    rows: param.int(10, [5, 30]),
    slant: param.deg(55, [45, 65]),
    step: param.int(5, [2, 10]),
    unit: param.mm(6, [3, 12]),
    frameWidth: param.mm(0.6, [0.1, 1.2]),
  },
  style: {
    ".angle": { fill: "none", stroke: "green", strokeWidth: 0.12 },
    ".frame": { stroke: "blue" },
    ".major": { fill: "none", stroke: "blue", strokeWidth: 0.4 },
    ".minor": { fill: "none", stroke: "magenta", strokeWidth: 0.12 },
  },
  profiles: { outlined: {}, filled: { ".frame": { fill: "#dbeafe" } } },
  render({ cols, rows, slant, step, unit, frameWidth }) {
    const canvas = Canvas({ width: cols * unit, height: rows * unit })
    const grid = Grid(canvas.inner, unit, step)
    return (
      <>
        <XMLDecl standalone="no" />
        <SVG canvas={canvas} shape-rendering="geometricPrecision">
          <rect width="100%" height="100%" fill="white" />
          <g id="Guides">
            <Guides grid={grid} slant={slant} unit={unit} />
            <rect
              id="frame"
              class="frame rule"
              {...inset(canvas.inner, frameWidth / 2)}
              stroke-width={geometric(frameWidth, "frameWidth")}
              fill="none"
            />
          </g>
        </SVG>
      </>
    )
  },
})
