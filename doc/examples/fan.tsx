const opacities = [0.25, 0.42, 0.6, 0.78, 1]
const middle = (opacities.length - 1) / 2
const spread = 20

function blade(opacity: number, index: number) {
  const angle = (index - middle) * spread
  return <rect x={-16} y={-78} width={32} height={84} rx={6} fill-opacity={opacity} transform={Rotate(angle)} />
}

export default (
  <SVG size={[160, 120]} unit="px" fill="purple" stroke="white" stroke-width={1.5}>
    <g transform={Translate(80, 96)}>
      {opacities.map(blade)}
      <circle r={4} fill="white" stroke="none" />
    </g>
  </SVG>
)
