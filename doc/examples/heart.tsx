const canvas = Canvas({ width: 120, height: 120, unit: "px", origin: [-10, -10] })
const heart = "M10 35 A20 20 0 0 1 50 35 A20 20 0 0 1 90 35 Q90 65 50 95 Q10 65 10 35 Z"

export default (
  <SVG canvas={canvas}>
    <mask id="heart" maskUnits="userSpaceOnUse" x={0} y={0} width={100} height={100}>
      <rect width={100} height={100} fill="white" />
      <path d={heart} fill="black" />
    </mask>
    <polygon points="-10,120 120,120 120,-10" fill="#e5c39c" />
    <circle cx={50} cy={50} r={50} fill="purple" mask="url(#heart)" />
  </SVG>
)
