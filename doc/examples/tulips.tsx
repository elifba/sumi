const leaf =
  "m 7.072424,8.784891 c -1.62123,1.620145 -4.24191,1.620145 -5.860483,0 -1.611497,-1.619275 -1.62034,-4.239086 0,-5.854824 l 2.928473,-2.930067 -0.48823,3.907639 3.42024,-0.977572 -0.98,3.417962 3.90758,-0.488766 -2.92758,2.925628"

const side = 3.5
const half = side / 2
const anchor = { x: 1.211941, y: 8.784891 }
export default (
  <SVG size={26} origin="center" unit="px" fill="purple">
    <defs>
      <path id="leaf" d={leaf} />
    </defs>
    <Repeat n={4}>
      {(i) => <use href="#leaf" x={half - anchor.x} y={-half - anchor.y} transform={Rotate(i * 90)} />}
    </Repeat>
    <rect x={-half} y={-half} width={side} height={side} />
  </SVG>
)
