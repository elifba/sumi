const outer = { x: 0, y: 0, width: 120, height: 120 }
const inner = { x: 0, y: 0, width: 44, height: 44 }
export default (
  <SVG size={120} unit="px">
    <defs>
      <pattern id="stripes" width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(45 60 60)">
        <rect x={2} width={4} height={8} fill="purple" />
      </pattern>
      <clipPath id="disc">
        <circle cx={60} cy={60} r={48} />
      </clipPath>
    </defs>
    <rect {...outer} fill="url(#stripes)" clip-path="url(#disc)" />
    <circle cx={22} cy={22} r={22} fill="purple" stroke="white" stroke-width={6} transform={Align(inner, outer)} />
  </SVG>
)
