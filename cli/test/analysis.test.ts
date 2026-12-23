import assert from "node:assert/strict"
import { test } from "node:test"
import { setup } from "./setup.ts"

test("A path query previews a shared edit in paper units, without writing the SVG", (t) => {
  const { run, write, read } = setup(t)
  const source =
    '<svg width="100mm" height="100mm" viewBox="0 0 100 100"><defs><path id="c" d="M0 20C0 0 20 0 20 20"/></defs><use id="a" href="#c"/><use id="b" href="#c" transform="translate(80 60) scale(-2)"/></svg>'
  write("curves.svg", source)
  const send = (query: object) => run("inspect", "curves.svg", JSON.stringify({ stableKey: "#a/#c", ...query }))
  const inspect = (query: object) => {
    const result = send(query)
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout).result
  }
  const row = inspect({ op: "ticks", stepMm: 5, lengthMm: 3 })
  assert.equal(row.linesMm.length, 9)
  const pair = inspect({ op: "at", where: "top", other: "#b/#c" })
  assert.deepEqual(pair.location.pointMm, { x: 10, y: 5 })
  assert.deepEqual(pair.corresponding.pointMm, { x: 60, y: 50 })
  const shift = { where: "bottom", stableKey: "#b/#c", byMm: { x: 0, y: 2 } }
  const edit = inspect({ op: "move", ...shift })
  assert.deepEqual(edit.affected, ["#a/#c", "#b/#c"])
  assert.equal(edit.edgesMm.length, 2)
  assert.equal(edit.afterMm.height - edit.beforeMm.height, 2)
  assert.equal(inspect({ op: "pull", ...shift }).edgesMm.length, 1)
  assert.deepEqual(inspect({ op: "control", node: 0, side: "out", byMm: { x: 1, y: 0 } }).edgesMm[0].curve.first, {
    x: 1,
    y: 0,
  })
  assert.equal(inspect({ op: "nearest", pointMm: { x: 10, y: 2 } }).locations[0].t, 0.5)
  const contact = inspect({ op: "contact", where: "top", other: "#a/#c", offsetMm: { x: 0, y: 1 } })
  assert.equal(contact.contacts[0].distanceMm, 1)
  assert.equal(contact.contacts[0].angle, 0)
  for (const query of [
    { op: "at", where: { t: 1, fraction: 1 } },
    { op: "move", ...shift, apply: true },
    { op: "ticks", stepMm: 0.0001, lengthMm: 1 },
    { op: "at", where: "toString" },
    { op: "at", where: "top", stableKey: "#c" },
  ]) {
    const output = send(query)
    assert.equal(output.status, 2, JSON.stringify(query))
    assert.match(output.stderr, /invalid-query/)
  }
  assert.equal(read("curves.svg"), source)
})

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

test("Brief keeps unknown geometry bounded and scopes follow-up queries to real descendants", (t) => {
  const { run, write } = setup(t)
  write(
    "chart.tsx",
    `export default <SVG canvas={Canvas(Paper.a4)}>
    <g id="labels"><Repeat n={80}>{i=><text id={"key-"+i}>{i}</text>}</Repeat></g>
    <text id="other">Unrelated</text>
  </SVG>`,
  )
  const inspect = (query: string) => {
    const result = run("inspect", "chart.tsx", query)
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout).result
  }
  const brief = inspect("brief")
  assert.equal(brief.unresolved, 83)
  assert.equal(brief.sourceSha256, JSON.parse(run("inspect", "chart.tsx", "snapshot").stdout).snapshot.sourceSha256)
  assert.equal(inspect("unresolved").length, 83)
  assert.equal(inspect("unresolved(#labels)").length, 81)
  assert.equal(inspect("nodes(#labels)").at(-1).id, "key-79")
  assert.equal(inspect("nodes(#*)").length, 82)
  assert.deepEqual(inspect("anchors"), ["#labels", { first: "#key-0", last: "#key-79", count: 80 }, "#other"])
  assert.equal(inspect("anchors(#labels)").length, 81)
})

test("A Finding leads to a declared geometric binding and an isolated trial", (t) => {
  const { run, write, read } = setup(t)
  write(
    "board.tsx",
    read("copperplate.tsx").replace(
      "  params: {",
      `  checks:[{
    id:"width",scope:"scene",title:"Frame width",
    run({params}){return {status:params.frameWidth>0.6?"fail":"pass",targets:["#frame"],detail:"Maximum width.",measured:{unit:"mm",value:params.frameWidth}}}
  }],
  params: {`,
    ),
  )
  const inspect = (query: string, ...args: string[]) => {
    const report = run("inspect", "board.tsx", query, ...args)
    assert.equal(report.status, 0, report.stderr)
    return JSON.parse(report.stdout).result
  }
  const [trial] = inspect("sensitivity(frameWidth)")
  assert.equal(trial.newFailures[0].checkId, "width")
  assert.equal(trial.geometryChanged, true)
  const override = "--set=frameWidth=0.8"
  assert.equal(inspect("brief", override).findings.failed, 1)
  const [finding] = inspect("findings", override).findings
  const { node, binding } = inspect("trace(" + finding.targets[0] + ")", override)
  assert.equal(node.strokeWidthLocked, true)
  assert.equal(node.strokeWidthMm, 0.8)
  assert.match(node.source.fileName, /board.tsx$/)
  assert.equal(binding.param, "frameWidth")
  assert.equal(binding.value, 0.8)
  assert.deepEqual(binding.declaration.range, [0.1, 1.2])
  const placed = inspect("trace(#slant-row-2/#slant-row/path[0])")
  assert.equal(placed.ancestors.at(-2).href, "#slant-row")
  assert.equal(placed.node.localToMm[5], 30)
  assert.equal(placed.binding, undefined)
  assert.equal(run("inspect", "board.tsx", "trace(.slant)").status, 2)
  assert.equal(inspect("brief").findings.failed, 0)
})

test("Inspect reads literal file documentation without executing code and resolves scoped docs", (t) => {
  const { run, write } = setup(t)
  write("only.svgx", 'export const doc = "Before editing"\nthrow new Error("Do not execute")')
  assert.equal(JSON.parse(run("inspect", "only.svgx", "preamble").stdout).result.text, "Before editing")
  write("bad.ts", "export const doc = String(12)")
  assert.equal(run("inspect", "bad.ts", "preamble").status, 2)
  write(
    "part.svgx",
    'export const doc = "Parts"\nexport function Part(){return <circle id="Dot" r={3} doc="Fixed radius"/>}',
  )
  const sheet = (text: string) =>
    write(
      "main.svgx",
      'import { Part } from "./part.svgx"\nexport const doc = `@define pitch Distance between centers`\n<SVG size={40} doc="Sheet"><g doc="' +
        text +
        '"><Part /></g></SVG>',
    )
  sheet("First")
  const data = JSON.parse(run("inspect", "main.svgx", "doc(#Dot)").stdout).result
  assert.deepEqual(
    data.modules.map((m: { text: string }) => m.text),
    ["@define pitch Distance between centers", "Parts"],
  )
  assert.deepEqual(data.modules[0].definitions, [{ name: "pitch", text: "Distance between centers" }])
  assert.deepEqual(
    data.entries.map((e: { text: string }) => e.text),
    ["Sheet", "First", "Fixed radius"],
  )
  assert.match(data.entries.at(-1).source.fileName, /part\.svgx$/)
  const render = () => JSON.parse(run("render", "main.svgx").stdout)
  const a = render()
  sheet("Second")
  const b = render()
  assert.equal(a.svg, b.svg)
  assert.ok(a.provenance.sourceSha256)
  assert.notEqual(a.provenance.sourceSha256, b.provenance.sourceSha256)
  assert.equal(a.provenance.geometryHash, b.provenance.geometryHash)
  assert.equal(a.provenance.styleHash, b.provenance.styleHash)
  write("sheet.svg", '<svg xmlns:_="urn:example" width="12" height="12"><g id="a" _:doc="Imported"/></svg>')
  const imported = JSON.parse(run("inspect", "sheet.svg", "doc(#a)").stdout).result
  assert.equal(imported.entries[0].origin, "derendered")
  assert.equal(run("inspect", "sheet.svg", "doc(#missing)").status, 2)
})
