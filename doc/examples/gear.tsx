const teeth = 8
const box = { x: -50, y: -50, width: 100, height: 100 }
export default (
  <SVG size={100} unit="px" origin="center" fill="purple">
    <mask id="hole" maskUnits="userSpaceOnUse" {...box}>
      <rect {...box} fill="white" />
      <circle r={15} fill="black" />
    </mask>
    <circle r={30} mask="url(#hole)" />
    <Repeat n={teeth / 2}>
      {(i) => <rect x={-5} y={-40} width={10} height={80} mask="url(#hole)" transform={Rotate((i * 360) / teeth)} />}
    </Repeat>
  </SVG>
)
