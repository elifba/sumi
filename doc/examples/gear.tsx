const canvas = Canvas({ width: 100, height: 100, unit: "px" })
const center = 50
const teeth = 8

export default (
  <SVG canvas={canvas} fill="purple">
    <mask id="hole" maskUnits="userSpaceOnUse" x={0} y={0} width={100} height={100}>
      <rect width={100} height={100} fill="white" />
      <circle cx={center} cy={center} r={15} fill="black" />
    </mask>
    <circle cx={center} cy={center} r={30} mask="url(#hole)" />
    <Repeat n={teeth / 2}>
      {(i) => (
        <rect
          x={45}
          y={10}
          width={10}
          height={80}
          mask="url(#hole)"
          transform={`rotate(${(i * 360) / teeth} ${center} ${center})`}
        />
      )}
    </Repeat>
  </SVG>
)
