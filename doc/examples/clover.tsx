const leaf = "m 0,10 c 5.53264,0 10,-4.479747 10,-10 -5.52589,0 -10,4.488702 -10,10"

export default (
  <SVG size={26} origin="center" unit="px" fill="purple">
    <defs>
      <path id="leaf" d={leaf} />
    </defs>
    <Repeat n={4}>{(i) => <use href="#leaf" y={-10} transform={Rotate(i * 90)} />}</Repeat>
  </SVG>
)
