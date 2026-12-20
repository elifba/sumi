export default (
  <SVG size={[180, 90]} unit="px" fill="purple">
    <mask id="face" fill="black">
      <rect id="base" width={180} height={90} fill="white" />
      <circle id="eye" cx={80} cy={23} r={6} />
      <polygon id="mouth" points="70,45 110,15 110,75" />
    </mask>
    <circle id="head" cx={70} cy={45} r={40} mask="url(#face)" />
    <g id="dots">
      <Tile.X def="dot" n={3} d={18}>
        <circle cx={110} cy={45} r={6} />
      </Tile.X>
    </g>
  </SVG>
)
