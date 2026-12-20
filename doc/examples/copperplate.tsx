import { params, rules, Squares } from "./squared.js"

export default SVG(
  {
    prolog: <XMLDecl standalone="no" />,
    params: { ...params, slant: deg(55, [45, 65]) },
    size: (p) => [p.cols * p.unit, p.rows * p.unit],
    "shape-rendering": "geometricPrecision",
    style: { ink: color("blue"), guide: color("green") },
    profiles: { print: { ink: "black", guide: "gray" } },
  },
  (p, s, { canvas, stroke }) => {
    const grid = Grid(canvas.inner, p.unit, p.step)
    return (
      <Layer id="Guides">
        <Style rules={rules} />
        <rect width="100%" height="100%" fill="white" />
        <Layer id="Slants">
          <Tile.Y def="slant-row" n={grid.rows} d={grid.row.height}>
            <Hatch
              box={grid.row}
              angle={180 - p.slant}
              step={p.unit}
              stroke={s.guide}
              stroke-width={0.12}
              fill="none"
            />
          </Tile.Y>
        </Layer>
        <Squares grid={grid} />
        <rect {...inset(canvas.inner, p.frameWidth / 2)} fill="none" stroke={s.ink} stroke-width={stroke.frameWidth} />
      </Layer>
    )
  },
)
