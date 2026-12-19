const canvas = Canvas({ width: 160, height: 120, unit: "px" })
const opacities = [0.25, 0.42, 0.6, 0.78, 1]
const spread = 20

export default (
  <SVG canvas={canvas} fill="purple" stroke="white" stroke-width={1.5}>
    {opacities.map((opacity, i) => {
      const angle = (i - (opacities.length - 1) / 2) * spread
      return (
        <rect x={64} y={18} width={32} height={84} rx={6} fill-opacity={opacity} transform={`rotate(${angle} 80 96)`} />
      )
    })}
    <circle cx={80} cy={96} r={4} fill="white" stroke="none" />
  </SVG>
)
