import { Logo } from "./logo.js"

const opacities = [0.8, 0.86, 0.92, 0.97, 1]
export default (
  <SVG size={[260, 135]} unit="px">
    <Tile def="logo" nx={4} ny={2} x={5} y={5} d={65} opacity={({ col, row }) => opacities[col + row - 2] ?? 1}>
      <Logo weight={2} />
    </Tile>
  </SVG>
)
