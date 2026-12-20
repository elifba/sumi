import { inkscape } from "@roktas/sumi/extension"
import { Canvas } from "@roktas/sumi/canvas"
import { SVG } from "@roktas/sumi/component"
const attrs = { id: "copy" }
export default (
  <SVG extensions={[inkscape()]} canvas={Canvas({ width: 12, height: 12 })} xmlns:xlink="http://www.w3.org/1999/xlink">
    <defs inkscape:label="Shapes">
      <circle id="dot" r={3} />
    </defs>
    <use {...attrs} key="a" xlink:href="#dot" />
  </SVG>
)
