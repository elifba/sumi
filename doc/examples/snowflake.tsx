// Branch geometry from https://svg-tutorial.com/svg/use
const branch = "M0 0V-90 M0 -20L20 -34 M0 -20L-20 -34 M0 -40L20 -54 M0 -40L-20 -54 M0 -60L20 -74 M0 -60L-20 -74"

export default (
  <SVG size={200} origin="center" unit="px">
    <path id="branch" stroke="purple" stroke-width={5} d={branch} />
    <Repeat n={5} start={1}>
      {(i) => <use href="#branch" transform={Rotate(60 * i)} />}
    </Repeat>
  </SVG>
)
