import { Canvas, Paper, param, SVG } from "@elifba/sumi"

export default SVG(
  {
    params: {
      paper: param.paper(Paper.a6),
      landscape: param.bool(false),
      position: param.enum("left", ["left", "right"]),
    },
    canvas: ({ paper, landscape }) => Canvas(landscape ? paper.landscape() : paper),
  },
  ({ position }, _s, { canvas, Handle }) => {
    const x = { left: 5, right: canvas.trim.width - 5 }[position]
    return (
      <>
        <circle id="mark" cx={x} cy={5} r={1} />
        <Handle
          id="side"
          at={{ x, y: 5 }}
          solve={({ pointer }) => ({ position: pointer.x < canvas.trim.width / 2 ? "left" : "right" })}
        />
      </>
    )
  },
)
