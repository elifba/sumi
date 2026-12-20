export default (
  <SVG size={[100, 101]} unit="px">
    <path fill="purple" d="M10 101 V50 A40 40 0 0 1 90 50 V101 L76 85 L63 101 L50 85 L37 101 L24 85 Z" />
    {[25, 50].map((x) => (
      <circle cx={x} cy={40} r={8} fill="white" />
    ))}
  </SVG>
)
