const ellipse = { cx: 75, cy: 50, rx: 70, ry: 40 }
const region = { center: { x: ellipse.cx, y: ellipse.cy }, rx: ellipse.rx, ry: ellipse.ry }
export default (
  <SVG size={[150, 100]} unit="px" shape-rendering="crispEdges">
    <ellipse {...ellipse} fill="#f8e6f8" />
    <Hatch region={region} angle={35} step={6} stroke="purple" stroke-width={0.5} />
    <ellipse {...ellipse} fill="none" stroke="blue" stroke-width={1.5} />
  </SVG>
)
