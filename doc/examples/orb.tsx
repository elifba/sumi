export default (
  <SVG size={[150, 100]} unit="px">
    <defs>
      <radialGradient id="orb" cx="35%" cy="30%" r="65%">
        <stop offset={0} stop-color="#f8e6f8" />
        <stop offset={0.5} stop-color="purple" />
        <stop offset={1} stop-color="#600060" />
      </radialGradient>
    </defs>
    <circle cx={75} cy={50} r={43} fill="url(#orb)" />
  </SVG>
)
