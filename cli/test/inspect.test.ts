import assert from "node:assert/strict"
import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { decodeBaseline } from "../src/baseline.ts"
import { test } from "node:test"
import { setup, sha } from "./harness.ts"

test("Matrix metadata does not apply Rules or render cells", (t) => {
  const { run, write } = setup(t)
  write(
    "matrix.ts",
    `
    export default matrix({
      params: { x: param.int(1) },
      axes: { x: [1, 2] },
      rules: [rule("stop", { intent: "Stop.", apply() { throw Error("Rule called."); } })],
      render() { throw Error("Render called."); }
    });`,
  )
  const metadata = run("inspect", "matrix.ts", "matrix")
  assert.equal(metadata.status, 0, metadata.stderr)
  assert.equal(JSON.parse(metadata.stdout).result.cells.length, 2)
  for (const flag of ["--profile=dark", "--set=x=2", "--variant=one"])
    assert.match(run("inspect", "missing.ts", "matrix", flag).stderr, /invalid-flag/)
})

test("A saved baseline pairs the same render and rebases only the drawing path", (t) => {
  const { cwd, run, read } = setup(t)
  mkdirSync(join(cwd, "saved"))
  const file = "saved/sheet.json"
  const args = ["inspect", "copperplate.tsx", "snapshot", "--set=slant=58"]
  const inline = run(...args)
  assert.equal(inline.status, 0, inline.stderr)
  const { snapshot, provenance } = JSON.parse(inline.stdout)
  assert.equal(snapshot.sourceSha256, provenance.sourceSha256)
  assert.equal(snapshot.inputsSha256, provenance.inputsSha256)
  assert.equal(provenance.drawing, "copperplate.tsx")
  assert.notEqual(
    snapshot.inputsSha256,
    JSON.parse(run("inspect", "copperplate.tsx", "snapshot").stdout).snapshot.inputsSha256,
  )
  const installed = run(...args, "--output", file)
  assert.equal(installed.status, 0, installed.stderr)
  const output = JSON.parse(installed.stdout)
  assert.equal(output.output, file)
  assert.equal(output.bytes, Buffer.byteLength(read(file)))
  assert.equal(output.snapshot, undefined)
  const saved = decodeBaseline(JSON.parse(read(file)))
  const { sourceSha256: _source, ...noSource } = saved.snapshot
  const { sourceSha256: _digest, ...noDigest } = provenance
  assert.throws(() => decodeBaseline({ ...saved, snapshot: noSource, provenance: noDigest }), /sourceSha256/)
  assert.deepEqual(saved, {
    schemaVersion: "sumi.baseline/1",
    snapshot,
    provenance: { ...provenance, drawing: "../copperplate.tsx" },
  })
  assert.equal(run(...args, "--output", file).status, 6)
  assert.equal(run(...args, "--output", "copperplate.tsx", "--overwrite").status, 6)
  for (const key of ["sourceSha256", "inputsSha256"]) {
    for (const field of ["snapshot", "provenance"] as const) {
      const changed = { ...saved[field], [key]: "f".repeat(64) }
      assert.throws(() => decodeBaseline({ ...saved, [field]: changed }), TypeError)
      assert.throws(
        () =>
          decodeBaseline({ ...saved, [field]: Object.fromEntries(Object.entries(changed).filter(([k]) => k !== key)) }),
        TypeError,
      )
    }
  }
  assert.throws(() => decodeBaseline({ ...saved, unexpected: {} }), /Unknown field/)
  assert.throws(() => decodeBaseline({ ...saved, provenance: { ...provenance, geometryHash: "short" } }), TypeError)
})

test("Reopened SVG snapshots record the source bytes without TSX provenance", (t) => {
  const { run, read } = setup(t)
  const args = ["inspect", "pacman.svg", "snapshot"]
  const response = run(...args, "--jsonl")
  assert.equal(response.status, 0, response.stderr)
  const [item, summary] = response.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
  assert.equal(item.type, "result")
  assert.equal(summary.succeeded, 1)
  assert.equal(item.provenance, null)
  assert.equal(item.snapshot.sourceSha256, sha(JSON.stringify([["pacman.svg", sha(read("pacman.svg"))]])))
  assert.equal(item.snapshot.nodes[0].origin, "derendered")
  assert.equal(run(...args, "--output", "saved.json").status, 0)
  assert.deepEqual(decodeBaseline(JSON.parse(read("saved.json"))), {
    schemaVersion: "sumi.baseline/1",
    snapshot: item.snapshot,
    provenance: null,
  })
})

test("Copperplate exposes the frame binding, distinct row placements and typed overrides", (t) => {
  const { run, read, write } = setup(t)
  const input = "copperplate.tsx"
  function inspect(query: string, ...args: string[]) {
    const report = run("inspect", input, query, ...args)
    assert.equal(report.status, 0, report.stderr)
    const parsed = JSON.parse(report.stdout)
    assert.equal(parsed.command, "inspect")
    return parsed.result
  }
  const [frame] = inspect("#frame", "--set=frameWidth=0.8")
  assert.deepEqual(frame.geometryBounds, { x: 0.4, y: 0.4, width: 89.2, height: 59.2 })
  assert.deepEqual(frame.strokeBounds, { x: 0, y: 0, width: 90, height: 60 })
  assert.equal(frame.strokeWidthLocked, true)
  assert.equal(frame.strokeWidthParam, "frameWidth")
  assert.equal(inspect(".slant").length, 30)
  assert.equal(inspect("#Squares/path[0]")[0].tag, "path")
  assert.equal(inspect("#slant-row-2/#slant-row/path[0]")[0].tag, "path")
  assert.deepEqual(inspect("#missing"), [])
  assert.equal(inspect("#slant-row-*").length, 2)
  const gaps = inspect("pitch(#slant-row-1, ink)")
  assert.equal(gaps.length, 14)
  for (const gap of gaps) assert.ok(Math.abs(gap - 5.88) < 1e-8)
  assert.equal(inspect("aligned(#slant-row-*, x, 1e-6)"), true)
  assert.deepEqual(inspect("spacing(#slant-row-*,y)"), [30])
  assert.deepEqual(inspect("clearance(#frame,trim,ink)", "--set=frameWidth=0.8"), [0])
  const { plotter, laser, print } = inspect("inventory")
  assert.equal(plotter.passes, 65)
  assert.equal(plotter.penLifts, 64)
  assert.equal(laser.openCount, 64)
  assert.equal(laser.closedCount, 1)
  assert.equal(laser.duplicateSegments, 7)
  assert.equal(plotter.penDown, laser.cutLength)
  assert.equal(print.minStroke, 0.12)
  assert.ok(Math.abs(print.minMargin + 0.2) < 1e-10)
  assert.deepEqual(print.swatches, ["white", "green", "magenta", "blue"])
  const filled = inspect("inventory", "--profile", "filled")
  assert.deepEqual(filled.laser, laser)
  assert.deepEqual(filled.print.swatches, [...print.swatches, "#dbeafe"])
  const file = run("inspect", input, "#frame", "--output", "frame.json")
  assert.equal(file.stdout, read("frame.json"))
  const original = JSON.parse(run("render", input).stdout)
  assert.equal(original.svg, read("copperplate.svg"))
  const changed = JSON.parse(run("render", input, "--set", "slant=58", "--set", "frameWidth=0.8").stdout)
  assert.notEqual(changed.provenance.geometryHash, original.provenance.geometryHash)
  assert.notEqual(changed.provenance.inputsSha256, original.provenance.inputsSha256)
  assert.equal(changed.provenance.sourceSha256, original.provenance.sourceSha256)
  const profiled = JSON.parse(run("render", input, "--profile", "filled").stdout)
  assert.equal(profiled.provenance.geometryHash, original.provenance.geometryHash)
  assert.notEqual(profiled.provenance.styleHash, original.provenance.styleHash)
  write(input, read(input).replace('".frame": { stroke: "blue" }', '".frame": { stroke: "red" }'))
  const red = JSON.parse(run("render", input).stdout)
  assert.equal(red.provenance.geometryHash, original.provenance.geometryHash)
  assert.notEqual(red.provenance.styleHash, original.provenance.styleHash)
  assert.equal(red.svg, original.svg.replace("stroke: blue;", "stroke: red;"))
})

test("Pair queries on reopened SVG report occurrence keys, physical gaps and incomplete evidence", (t) => {
  const { run, write, read } = setup(t)
  write(
    "pair.svg",
    `<svg width="40mm" height="20mm" viewBox="0 0 20 10">
    <rect id="frame" width="20" height="10"/>
    <g stroke="black" stroke-width="1">
      <circle id="a.left" class="dot" cx="3" cy="5" r="3"/>
      <circle id="b" class="dot" cx="12" cy="5" r="3"/>
    </g>
    <text id="name">Label</text>
  </svg>`,
  )
  function inspect(query: string) {
    const result = run("inspect", "pair.svg", query, "--output", "result.json", "--overwrite")
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, read("result.json"))
    return JSON.parse(result.stdout).result
  }
  const pair = { a: "#a.left", b: "#b" }
  assert.deepEqual(inspect("distance(#a.left, #b)"), [{ ...pair, distance: 6 }])
  assert.deepEqual(inspect("distance(#a.left,#b,ink)"), [{ ...pair, distance: 4 }])
  assert.deepEqual(inspect("overlaps(.dot)"), [{ ...pair, overlaps: false }])
  assert.deepEqual(inspect("overlaps(#frame,#b)"), [{ a: "#frame", b: "#b", overlaps: true }])
  assert.deepEqual(inspect("contains(#frame,.dot)"), [
    { a: "#frame", b: "#a.left", contains: true },
    { a: "#frame", b: "#b", contains: true },
  ])
  assert.deepEqual(inspect("distance(#name,#b)"), [{ a: "#name", b: "#b", distance: "needs-dom" }])
  const { plotter, laser, print } = inspect("inventory")
  assert.equal(plotter.passes, 2)
  assert.equal(laser.closedCount, 2)
  assert.ok(Math.abs(laser.cutLength - 24 * Math.PI) < 1e-10)
  assert.equal(print.minStroke, 2)
  assert.equal(print.inkBounds, "incomplete")
  assert.deepEqual(inspect("contains(#absent,#b)"), [])
})

test("Invalid Params and predicate queries stop before installation", (t) => {
  const { run, read, write } = setup(t)
  write("result.json", "original")
  for (const args of [
    ["--set", "slant=70"],
    ["--set", "cols=10.5"],
    ["--set", "unknown=1"],
    ["--profile", "missing"],
    ["--set", "slant=60", "--set", "slant=58"],
    ["pitch(#Squares)"],
    ["pitch(pitch(#frame))"],
    ["pitch(#frame,box)"],
    ["distance(#frame)"],
    ["distance(#frame,#Squares,stroke)"],
    ["contains(#missing,ink)"],
    ["contains(#frame,#Squares,ink)"],
    ["overlaps(#frame,)"],
    ["overlaps(#frame,#Squares,#frame)"],
    ["aligned(.major, z)"],
    ["aligned(.major, x, 1e309)"],
    ["aligned(.major, y, 0x10)"],
    ["spacing(.major, x, y)"],
    ["clearance(#frame,,ink)"],
    ["clearance(#frame, canvas)"],
  ]) {
    const failed = run("inspect", "copperplate.tsx", ...args, "--output", "result.json", "--overwrite")
    assert.equal(failed.status, 2, failed.stdout)
    assert.equal(read("result.json"), "original")
  }
})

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
  const row = inspect({ op: "ticks", step: 5, length: 3 })
  assert.equal(row.lines.length, 9)
  const pair = inspect({ op: "at", where: "top", other: "#b/#c" })
  assert.deepEqual(pair.location.point, { x: 10, y: 5 })
  assert.deepEqual(pair.corresponding.point, { x: 60, y: 50 })
  const shift = { where: "bottom", stableKey: "#b/#c", by: { x: 0, y: 2 } }
  const edit = inspect({ op: "move", ...shift })
  assert.deepEqual(edit.affected, ["#a/#c", "#b/#c"])
  assert.equal(edit.edges.length, 2)
  assert.equal(edit.edges[0].curve.kind, "cubic")
  assert.equal(edit.afterBounds.height - edit.beforeBounds.height, 2)
  assert.equal(inspect({ op: "pull", ...shift }).edges.length, 1)
  assert.deepEqual(inspect({ op: "control", node: 0, side: "out", by: { x: 1, y: 0 } }).edges[0].curve.first, {
    x: 1,
    y: 0,
  })
  assert.equal(inspect({ op: "nearest", point: { x: 10, y: 2 } }).locations[0].t, 0.5)
  const contact = inspect({ op: "contact", where: "top", other: "#a/#c", offset: { x: 0, y: 1 } })
  assert.equal(contact.contacts[0].distance, 1)
  assert.equal(contact.contacts[0].angle, 0)
  for (const query of [
    { op: "at", where: { t: 1, fraction: 1 } },
    { op: "move", ...shift, apply: true },
    { op: "ticks", step: 0.0001, length: 1 },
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
    `export default SVG({
    params:{ x:param.int(1,[1,3]), width:param.mm(4,[2,6],0.5), ink:param.num(1), flag:param.bool(true) },
    canvas:Canvas(Paper.a4)
  },({ x,width,ink })=><rect x={x} width={width} height={3} stroke="black" stroke-width={ink}/>)`,
  )
  const result = run("inspect", "probe.tsx", "sensitivity()", "--set=x=3")
  assert.equal(result.status, 0, result.stderr)
  const {
    result: [x, width, ink, ...rest],
  } = JSON.parse(result.stdout)
  assert.deepEqual([x.value, width.value, ink.value], [2, 4.5, 1.01])
  assert.equal(width.geometryBounds.x, 3)
  assert.equal(width.geometryChanged, true)
  assert.equal(ink.geometryChanged, false)
  assert.equal(ink.styleChanged, true)
  assert.deepEqual(rest, [])
})

test("Discrete sensitivity and sweeps use declared numeric choices", (t) => {
  const { run, write } = setup(t)
  write(
    "sizes.svgx",
    "SVG({ size: 10, params: { x: param.discrete(mm(0.3), [0.4, 0.1, 0.3, 0.2]), fixed: param.discrete(int(1), [1]) } }, p => <circle r={p.x}/>)",
  )
  const values = (query: string, ...edits: string[]) => {
    const output = run("inspect", "sizes.svgx", query, ...edits)
    assert.equal(output.status, 0, output.stderr)
    return JSON.parse(output.stdout).result.map((trial: { value: number }) => trial.value)
  }
  assert.deepEqual(values("sensitivity()"), [0.4])
  assert.deepEqual(values("sensitivity(x)", "--set=x=0.4"), [0.3])
  assert.deepEqual(values("scan(x,0.1..0.4,0.1)"), [0.1, 0.2, 0.3, 0.4])
  assert.match(run("inspect", "sizes.svgx", "scan(x,0.1..0.4,0.15)").stderr, /invalid-query/)
})

test("Scan samples a selected Matrix cell without accumulating changes", (t) => {
  const { run } = setup(t)
  const id = JSON.parse(run("inspect", "parallel.tsx", "matrix").stdout).result.cells[0].variantId
  const inspect = (query: string) => run("inspect", "parallel.tsx", query, "--variant=" + id, "--set=nib=3.1")
  const output = inspect("scan(nib, 3..3.3, 0.1)")
  assert.equal(output.status, 0, output.stderr)
  const { result } = JSON.parse(output.stdout)
  assert.deepEqual(
    result.map((s: { value: number }) => s.value),
    [3, 3.1, 3.2, 3.3],
  )
  assert.equal(result[1].geometryChanged, false)
  assert.equal(result[2].geometryChanged, true)
  for (const query of [
    "scan(nib,1..3,1)",
    "scan(paper,0..1,1)",
    "scan(nib,2..3,0)",
    "scan(nib,2..3,0.001)",
    "scan(nib,3..2,1)",
    "scan(nib,3...5,1)",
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
  const { members, pitch } = JSON.parse(result.stdout).result
  assert.equal(pitch, 40)
  assert.deepEqual(members[1], { stableKey: "#b", center: 51, residual: 1 })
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
  assert.equal(node.strokeWidth, 0.8)
  assert.match(node.source.file, /board.tsx$/)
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
  assert.match(data.entries.at(-1).source.file, /part\.svgx$/)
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

test("Inspect exposes inputs, traces exact keys, and explains excluded rows (X14, X15, X16)", (t) => {
  const { run, write } = setup(t)
  const crown = resolve("etc/agents/skills/sumi/examples/crown.svgx")
  const brief = JSON.parse(run("inspect", crown, "brief").stdout).result
  assert.deepEqual(brief.inputs, { params: 1, style: 1, profiles: 0, handles: 1 })
  const inputs = JSON.parse(run("inspect", crown, "inputs", "--set=rise=6", "--style=ink=blue").stdout).result
  assert.equal(inputs.params.rise.value, 6)
  assert.deepEqual(inputs.params.rise.declaration.range, [0, 8])
  assert.equal(inputs.style.ink.value, "#0000ff")
  assert.deepEqual(inputs.handles[0].vary, ["rise"])
  assert.equal(inputs.handles[0].mode, "vary")

  const direct = run("inspect", crown, "trace(#arch)")
  const copy = run("inspect", crown, "trace(#copy/#arch)")
  assert.equal(direct.status, 0, direct.stderr)
  assert.equal(copy.status, 0, copy.stderr)
  assert.equal(JSON.parse(direct.stdout).result.node.stableKey, "#arch")
  assert.equal(JSON.parse(copy.stdout).result.node.stableKey, "#copy/#arch")
  assert.equal(JSON.parse(run("inspect", crown, "#arch").stdout).result.length, 2)

  write(
    "pair.svgx",
    `const d = SVG({
      size: 20,
      params: { a: choice("x", "y"), b: choice("m", "n") },
      exclude: (p) => (p.a === "x" && p.b === "n" ? "No x with n." : false),
    }, () => <rect width={5} height={5} />)
    matrix({ drawing: d, axes: { a: ["x", "y"], b: ["m", "n"] } })`,
  )
  const meta = JSON.parse(run("inspect", "pair.svgx", "matrix").stdout).result
  assert.equal(meta.cells.length, 3)
  assert.equal(meta.excluded, undefined)
  const excluded = JSON.parse(run("inspect", "pair.svgx", "excluded", "--set=a=x").stdout).result
  assert.equal(excluded.included.length, 1)
  assert.deepEqual(excluded.excluded, [{ row: { a: "x", b: "n", profile: null }, reason: "No x with n." }])
  assert.equal(run("inspect", "pair.svgx", "excluded", "--matrix").status, 2)

  write(
    "preset.svgx",
    `SVG({ size: 20, params: {}, style: { ink: color("black") }, profiles: { blue: { ink: "blue" } } }, (_, s) => <rect width={5} height={5} fill={s.ink} />)`,
  )
  const presetInputs = JSON.parse(run("inspect", "preset.svgx", "inputs", "--profile", "blue").stdout).result
  assert.equal(presetInputs.style.ink.value, "#0000ff")
})

test("Examples and skill regressions cover source traces, sequence diffs, marks, clipping, and needle checks (X06, X08, X09, X10, X11)", (t) => {
  const { run, write } = setup(t)

  const archesUse = JSON.parse(run("inspect", resolve("doc/examples/arches.svgx"), "trace(#model-1-1)").stdout).result
  assert.match(archesUse.node.source.file, /arches\.svgx$/)
  const archesPath = JSON.parse(
    run("inspect", resolve("doc/examples/arches.svgx"), "trace(#model-1-1/#arch)").stdout,
  ).result
  assert.match(archesPath.node.source.file, /arch\.svgx$/)
  const copperUse = JSON.parse(
    run("inspect", resolve("doc/examples/copperplate.svgx"), "trace(#Slants/use[0])").stdout,
  ).result
  assert.match(copperUse.node.source.file, /copperplate\.svgx$/)
  const copperPath = JSON.parse(
    run("inspect", resolve("doc/examples/copperplate.svgx"), "trace(#Slants/use[0]/#slant-row/path[0])").stdout,
  ).result
  assert.match(copperPath.node.source.file, /copperplate\.svgx$/)

  const seq = run("diff", resolve("etc/agents/skills/sumi/examples/sizes.svgx"), "--sequence")
  assert.equal(seq.status, 0, seq.stderr)
  const seqReport = JSON.parse(seq.stdout).items[0].diff
  assert.equal(seqReport.unchanged.length, 16)
  assert.equal(seqReport.added.length, 16)
  assert.equal(seqReport.unresolved.length, 0)
  assert.deepEqual(
    seqReport.geometryChanged.map((item: { stableKey: string }) => item.stableKey),
    ["/svg"],
  )

  const rulerPath = resolve("doc/examples/ruler.svgx")
  write(
    "ruler93.svgx",
    `import { marks } from ${JSON.stringify(rulerPath)}
    const m = marks(93)
    SVG({ size: 100 }, () => (
      <g>
        {m.majors.map((x) => <circle class="major" cx={x} cy={1} r={0.5} />)}
        {m.halves.map((x) => <circle class="half" cx={x} cy={2} r={0.5} />)}
        {m.minors.map((x) => <circle class="minor" cx={x} cy={3} r={0.5} />)}
      </g>
    ))`,
  )
  const majorXs = JSON.parse(run("inspect", "ruler93.svgx", ".major").stdout).result.map(
    (n: { geometryBounds: { x: number } }) => n.geometryBounds.x + 0.5,
  )
  const halfXs = JSON.parse(run("inspect", "ruler93.svgx", ".half").stdout).result.map(
    (n: { geometryBounds: { x: number } }) => n.geometryBounds.x + 0.5,
  )
  const minorXs = JSON.parse(run("inspect", "ruler93.svgx", ".minor").stdout).result.map(
    (n: { geometryBounds: { x: number } }) => n.geometryBounds.x + 0.5,
  )
  assert.equal(majorXs.length, 10)
  assert.equal(majorXs[0], 1.5)
  assert.deepEqual(halfXs, [6.5, 16.5, 26.5, 36.5, 46.5, 56.5, 66.5, 76.5, 86.5])
  assert.equal(minorXs.length, 72)
  assert.equal(new Set([...majorXs, ...halfXs, ...minorXs]).size, 91)

  for (const example of ["doc/examples/squared.svgx", "doc/examples/copperplate.svgx"]) {
    const printVerify = run("verify", resolve(example), "--policy", "print")
    assert.equal(printVerify.status, 0, `${example} print: ${printVerify.stderr}`)
    const printFindings: { checkId: string; status: string; measured?: { value?: number } }[] = JSON.parse(
      printVerify.stdout,
    ).findings
    assert.ok(printFindings.every((f) => f.status === "pass"))
    const canvasCheck = printFindings.find((f) => f.checkId === "withinCanvas")
    assert.equal(canvasCheck?.measured?.value, 0)

    const laserVerify = run("verify", resolve(example), "--policy", "laser")
    assert.equal(laserVerify.status, 0, `${example} laser: ${laserVerify.stderr}`)
    const laserFindings: { checkId: string; status: string; measured?: { value?: number } }[] = JSON.parse(
      laserVerify.stdout,
    ).findings
    assert.ok(laserFindings.every((f) => f.status === "pass"))
    const dupCheck = laserFindings.find((f) => f.checkId === "noDuplicates")
    assert.equal(dupCheck?.measured?.value, 0)
  }

  for (const args of [[], ["--set=fraction=0"], ["--set=fraction=0.5"], ["--set=fraction=1"]]) {
    const bearings = run("verify", resolve("doc/examples/bearings.svgx"), ...args)
    assert.equal(bearings.status, 0, bearings.stderr)
    const findings: { checkId: string; status: string }[] = JSON.parse(bearings.stdout).findings
    assert.ok(findings.some((f) => f.checkId === "needle-bounds" && f.status === "pass"))
    assert.ok(!findings.some((f) => f.checkId === "dial-bounds"))
  }
})
