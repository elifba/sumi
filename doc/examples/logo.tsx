const curve =
  "m 30,30 c 0,0 18.39,7.089444 18.39,15 C 48.39,52.910556 30,60 30,60 M 30,0 C 30,0 11.61,7.089442 11.61,14.999998 C 11.61,22.910556 30,30 30,30"
export function Logo({ weight }: { weight: number }) {
  return (
    <g fill="none" stroke-linecap="round" stroke-width={weight}>
      <defs>
        <path id="curve" d={curve} />
      </defs>
      <use href="#curve" stroke="lightgrey" transform={Translate.X(60).Flip.X()} />
      <use href="#curve" stroke="purple" />
    </g>
  )
}

export default (
  <SVG size={120} unit="px" viewBox={[-1, -1, 62, 62]}>
    <Logo weight={1.5} />
  </SVG>
)
