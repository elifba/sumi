import { Canvas } from "moyo/canvas";
import { SVG } from "moyo/component";
const attrs = { id: "copy" };
export default (
  <SVG canvas={Canvas({ width: 12, height: 12 })} xmlns:xlink="http://www.w3.org/1999/xlink">
    <defs>
      <circle id="dot" r={3} />
    </defs>
    <use {...attrs} key="a" xlink:href="#dot" />
  </SVG>
);
