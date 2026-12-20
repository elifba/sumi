import assert from "node:assert/strict"
import { test } from "node:test"
import { setup } from "./setup.ts"

test("Sensitivity probes effective numeric Params independently, including upper bounds", (t) => {
  const { run, write } = setup(t)
  write(
    "probe.tsx",
    `export default drawing({
    params:{ x:param.int(1,[1,3]), width:param.mm(4,[2,6],0.5), ink:param.num(1), flag:param.bool(true) },
    render({ x,width,ink }) {
      return <SVG canvas={Canvas(Paper.a4)}><rect x={x} width={width} height={3} stroke="black" stroke-width={ink}/></SVG>
    }
  })`,
  )
  const result = run("inspect", "probe.tsx", "sensitivity()", "--set=x=3")
  assert.equal(result.status, 0, result.stderr)
  const {
    result: [x, width, ink, ...rest],
  } = JSON.parse(result.stdout)
  assert.deepEqual([x.value, width.value, ink.value], [2, 4.5, 1.01])
  assert.equal(width.geometryBboxMm.x, 3)
  assert.equal(width.geometryChanged, true)
  assert.equal(ink.geometryChanged, false)
  assert.equal(ink.styleChanged, true)
  assert.deepEqual(rest, [])
})

test("Sweep samples a selected Matrix cell without accumulating changes", (t) => {
  const { run } = setup(t)
  const id = JSON.parse(run("inspect", "parallel.tsx", "matrix").stdout).result.cells[0].variantId
  const inspect = (query: string) => run("inspect", "parallel.tsx", query, "--variant=" + id, "--set=nib=3.1")
  const output = inspect("sweep(nib, 3..3.3, 0.1)")
  assert.equal(output.status, 0, output.stderr)
  const { result } = JSON.parse(output.stdout)
  assert.deepEqual(
    result.map((s: { value: number }) => s.value),
    [3, 3.1, 3.2, 3.3],
  )
  assert.equal(result[1].geometryChanged, false)
  assert.equal(result[2].geometryChanged, true)
  for (const query of [
    "sweep(nib,1..3,1)",
    "sweep(paper,0..1,1)",
    "sweep(nib,2..3,0)",
    "sweep(nib,2..3,0.001)",
    "sweep(nib,3..2,1)",
  ]) {
    assert.match(inspect(query).stderr, /invalid-query/)
  }
})

test("Static SVG recovery reports observations without selecting a rule", (t) => {
  const { run, write } = setup(t)
  write(
    "row.svg",
    `<svg width="100mm" height="20mm" viewBox="0 0 100 20">
    <circle id="a" class="mark" cx="10" cy="5" r="1"/>
    <circle id="b" class="mark" cx="51" cy="5" r="1"/>
    <circle id="c" class="mark" cx="90" cy="5" r="1"/>
    <rect id="cover" width="20" height="20"/>
  </svg>`,
  )
  const result = run("inspect", "row.svg", "recover(.mark,x)")
  assert.equal(result.status, 0, result.stderr)
  const { members, pitchMm } = JSON.parse(result.stdout).result
  assert.equal(pitchMm, 40)
  assert.deepEqual(members[1], { stableKey: "#b", centerMm: 51, residualMm: 1 })
  const occlusion = run("inspect", "row.svg", "occluded(#a,#cover)")
  assert.deepEqual(JSON.parse(occlusion.stdout).result, [{ a: "#a", b: "#cover", occluded: true }])
})
