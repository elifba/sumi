import assert from "node:assert/strict"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { hash } from "@elifba/sumi/scene"
import { decodeVariant } from "@elifba/sumi/wire"
import { test } from "node:test"
import { setup } from "./harness.ts"

test("Replay verifies the saved precision and effective inputs before edits", async (t) => {
  const { run, read, write, cwd } = setup(t)
  const input = "copperplate.tsx"
  const drawing = "../" + input
  const file = "saved/guide.json"
  mkdirSync(join(cwd, "saved"))
  const precision = 6
  const profile = "outlined"
  const params = { cols: 15, rows: 10, slant: 55, step: 5, unit: 6, frameWidth: 0.6 }
  const style = { ".angle": { stroke: "blue" }, ".slant": { stroke: "red" } }
  function styled(digits: number, slant = 55, selected = profile) {
    write(
      "styled.tsx",
      `import guide from "./copperplate.js";
      import { withStyles } from "@elifba/sumi";
      export default withStyles(guide({ slant: ${slant} }, {profile:"${selected}"}), { paint: ${JSON.stringify(style)} });`,
    )
    const output = run("render", "styled.tsx", "--precision", String(digits))
    assert.equal(output.status, 0, output.stderr)
    return JSON.parse(output.stdout)
  }
  const tree = styled(precision)
  const result = JSON.parse(run("render", input, "--precision=6", "--profile=outlined").stdout)
  const provenance = {
    ...result.provenance,
    drawing,
    styleHash: tree.provenance.styleHash,
    inputsSha256: await hash([null, params, profile, style, precision]),
  }
  const saved = decodeVariant({
    schemaVersion: "sumi.variant/1",
    drawing,
    params,
    profile,
    precision,
    style: {},
    rules: style,
    provenance,
  })
  write(file, JSON.stringify(saved))
  const first = run("render", "--variant", file)
  assert.equal(first.status, 0, first.stderr)
  assert.equal(JSON.parse(first.stdout).svg, tree.svg)
  assert.deepEqual(JSON.parse(first.stdout).provenance, { ...provenance, drawing: input })
  write(file, JSON.stringify({ ...saved, rules: { ".slant": style[".slant"], ".angle": style[".angle"] } }))
  assert.equal(run("svgx", file).stdout, tree.svg)
  const four = run("svgx", file, "--precision=4")
  assert.notEqual(four.stdout, tree.svg)
  assert.equal(four.stdout, styled(4).svg)
  const edited = run("svgx", file, "--set=slant=58", "--profile=filled")
  assert.equal(edited.stdout, styled(precision, 58, "filled").svg)
  const snapshot = JSON.parse(run("inspect", file, "snapshot").stdout)
  assert.equal(snapshot.snapshot.inputsSha256, provenance.inputsSha256)
  const original = read(file)
  assert.equal(run("svgx", file, "--save").status, 2)
  assert.equal(run("inspect", file, "snapshot", "--output", file, "--overwrite").status, 6)
  assert.equal(read(file), original)
  write("out.svg", "original")
  for (const change of [
    { params: { ...params, slant: 58 } },
    { params: { ...params, slant: 90 } },
    { params: {} },
    { precision: 4 },
    { provenance: { ...provenance, sumiVersion: "0.0.1" } },
    { provenance: { ...provenance, styleHash: "1".repeat(64) } },
  ]) {
    write(file, JSON.stringify({ ...saved, ...change }))
    const failed = run("render", file, "--precision=6", "--set=slant=55", "--output", "out.svg", "--overwrite")
    assert.equal(failed.status, 2)
    assert.equal(JSON.parse(failed.stdout).diagnostics[0].code, "replay-mismatch")
    assert.equal(read("out.svg"), "original")
  }
})

test("Replay checks transitive source drift and reuses a single unedited render", (t) => {
  const { run, write, read } = setup(t)
  const drawing = "sheet.tsx"
  write("size.ts", "export const radius = 4;")
  write(
    drawing,
    `import { Canvas, SVG } from "@elifba/sumi";
    import { radius } from "./size.js";
    let calls = 0;
    export default SVG({ params: {}, canvas: Canvas({ width: 30, height: 20 }) }, () => {
      if (++calls > 1) throw Error("Rendered twice.");
      return <circle r={radius} />;
    });`,
  )
  const original = run("render", drawing)
  assert.equal(original.status, 0, original.stderr)
  const { provenance } = JSON.parse(original.stdout)
  const saved = {
    schemaVersion: "sumi.variant/1",
    drawing,
    precision: 4,
    params: {},
    profile: null,
    style: {},
    rules: {},
    provenance,
  }
  write("sheet.json", JSON.stringify(saved))
  assert.equal(run("render", "sheet.json").stdout, original.stdout)
  write("size.ts", read("size.ts") + "\n")
  const failed = run("render", "sheet.json")
  assert.equal(failed.status, 2)
  assert.match(failed.stderr, /replay-mismatch.*sourceSha256/)
  write(drawing, 'throw Error("Unexpected module load.");')
  for (const update of [{ extra: true }, { schemaVersion: "sumi.variant/2" }]) {
    write("sheet.json", JSON.stringify({ ...saved, ...update }))
    const rejected = run("render", "sheet.json")
    assert.equal(rejected.status, 2)
    assert.match(rejected.stderr, /invalid-input|unsupported-version/)
  }
  assert.equal(run("render", "sheet.json", "--variant", "sheet.json").status, 2)
})

test("Text edits accept empty strings and signed numbers use the same decimal syntax", (t) => {
  const { write, run } = setup(t)
  write("label.svgx", 'SVG({params:{title:text("Title"),x:mm(1)},size:20},p=><text x={p.x}>{p.title}</text>)')
  const result = run("svgx", "label.svgx", "--set=title=", "--set=x=+2")
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /<text x="2"/)
  assert.doesNotMatch(result.stdout, /Title/)
})

test("Extensionless Drawings preserve named edits and declared inputs across replay", (t) => {
  const { write, run } = setup(t)
  const entry = `#!/usr/bin/env svgx
const count=2
SVG({params:{unit:cm(1),title:text("X",[1,2]),aspect:ratio(2,1)},size:p=>[p.unit*count,20],
style:{ink:color("red"),opacity:percent(75)},profiles:{print:{ink:"black"}}},
(p,s)=><text x={p.unit} y={p.aspect} fill={s.ink} opacity={s.opacity}>{p.title}</text>)`
  write("poster", entry)
  const flags = [
    "--set",
    "aspect=16:9",
    "--set",
    "title=👩‍🔬",
    "--profile",
    "print",
    "--style",
    "ink=navy",
    "--style",
    "opacity=40",
  ]
  const first = run("render", "poster", ...flags)
  assert.equal(first.status, 0, first.stderr)
  const { svg, provenance } = JSON.parse(first.stdout)
  assert.match(svg, /x="10"/)
  assert.match(svg, /y="1.7778"/)
  assert.match(svg, /fill="#000080"/)
  assert.match(svg, /opacity="0.4"/)
  write(
    "poster.json",
    JSON.stringify({
      schemaVersion: "sumi.variant/1",
      drawing: "poster",
      precision: 4,
      params: { unit: 1, title: "👩‍🔬", aspect: [16, 9] },
      style: { ink: "#000080", opacity: 40 },
      rules: {},
      profile: "print",
      provenance,
    }),
  )
  const replay = run("svgx", "poster.json")
  assert.equal(replay.status, 0, replay.stderr)
  assert.equal(replay.stdout, svg)
  assert.equal(run("svgx", "poster", "--style", "ink=redd").status, 2)
  assert.equal(run("svgx", "poster", "--set", "title=long").status, 2)
  write("dot", "#!/usr/bin/env svgx\n<SVG size={10}><circle r={4}/></SVG>")
  assert.match(run("svgx", "dot").stdout, /<circle r="4"/)
})

test("A partial named edit preserves the rest of a saved Matrix selection", (t) => {
  const { write, run } = setup(t)
  write(
    "ink.svgx",
    `const mark=SVG({size:20,params:{},style:{ink:color("red"),opacity:percent(75)}},(_,s)=><rect width={10} height={10} fill={s.ink} opacity={s.opacity}/>)
export default matrix({drawings:{mark}})`,
  )
  const render = (...args: string[]) => {
    const out = run("render", ...args)
    assert.equal(out.status, 0, out.stderr)
    return JSON.parse(out.stdout)
  }
  const lock = ["verify", "ink.svgx", "--variant=mark", "--baseline=ink.svgx", "--lock=mark"]
  assert.equal(run(...lock).status, 0)
  assert.equal(run(...lock, "--style=ink=navy").status, 5)
  const first = render("ink.svgx", "--variant=mark", "--style=ink=navy", "--style=opacity=40")
  write(
    "saved.json",
    JSON.stringify({
      schemaVersion: "sumi.variant/1",
      matrix: "ink.svgx",
      variantId: "mark",
      precision: 4,
      params: {},
      profile: null,
      style: { ink: "#000080", opacity: 40 },
      rules: {},
      provenance: first.provenance,
    }),
  )
  for (const [edit, kept] of [
    ["ink=green", "opacity=40"],
    ["opacity=10", "ink=navy"],
  ] as const) {
    const replay = render("saved.json", "--style=" + edit)
    const direct = render("ink.svgx", "--variant=mark", "--style=" + edit, "--style=" + kept)
    assert.equal(replay.svg, direct.svg)
    assert.deepEqual(replay.provenance, direct.provenance)
  }
})
