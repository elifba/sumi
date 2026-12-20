import { Canvas, SVG, XMLDecl } from "@roktas/sumi"
import { Dots } from "./dots.js"

const canvas = Canvas({ width: 180, height: 90, unit: "px" })
const pitch = 18

export default (
  <>
    <XMLDecl standalone="no" />
    <SVG canvas={canvas} fill="purple">
      <mask id="face" fill="black">
        <rect id="base" width={180} height={90} fill="white" />
        <circle id="eye" cx={80} cy={23} r={6} />
        <polygon id="mouth" points="70,45 110,15 110,75" />
      </mask>
      <circle id="head" cx={70} cy={45} r={40} mask="url(#face)" />
      <Dots pitch={pitch} />
    </SVG>
  </>
)
