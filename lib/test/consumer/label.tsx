import { Canvas, drawing, Paper, param, SVG } from "@roktas/sumi"

export default drawing({
  params: {
    paper: param.paper(Paper.a6),
    landscape: param.bool(false),
    position: param.enum("left", ["left", "right"]),
  },
  render({ paper, landscape, position }, { Handle }) {
    const canvas = Canvas(landscape ? paper.landscape() : paper)
    const x = { left: 5, right: canvas.trim.width - 5 }[position]
    return (
      <SVG canvas={canvas}>
        <circle id="mark" cx={x} cy={5} r={1} />
        <Handle
          id="side"
          at={{ x, y: 5 }}
          solve={({ ptr }) => ({ position: ptr.x < canvas.trim.width / 2 ? "left" : "right" })}
        />
      </SVG>
    )
  },
})
