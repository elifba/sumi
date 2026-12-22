import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { linkSync, mkdirSync, readdirSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { decompile } from "@roktas/sumi/derender"
import { sample } from "../../lib/test/consumer/imports.ts"
import { setup } from "./setup.ts"
import { decodeBaseline } from "../src/baseline.ts"
import { hash } from "@roktas/sumi"
import { decodeVariant } from "@roktas/sumi/wire"

const sha = (content: string) => createHash("sha256").update(content).digest("hex")

test("Matrix output preserves order, cell identity and JSON Lines parity", (t) => {
  const { run, read, cwd } = setup(t)
  const matrix = "parallel.tsx"
  const inline = run("render", matrix, "--matrix")
  assert.equal(inline.status, 0, inline.stderr)
  const { items, summary } = JSON.parse(inline.stdout)
  assert.deepEqual(summary, { succeeded: 22, failed: 0, exitCode: 0 })
  const directory = "cards.pdf"
  mkdirSync(join(cwd, directory))
  const rendered = run("render", matrix, "--matrix", "--output", directory)
  assert.equal(rendered.status, 0, rendered.stderr)
  const files = JSON.parse(rendered.stdout).items
  for (const [index, item] of items.entries()) {
    assert.equal(item.index, index)
    assert.equal(item.provenance.renderOrderIndex, index)
    assert.equal(files[index].output, directory + "/" + item.variantId + ".svg")
    assert.equal(read(files[index].output), item.svg)
    assert.equal(files[index].provenance.matrix, "../" + matrix)
    assert.equal(files[index].provenance.inputsSha256, item.provenance.inputsSha256)
  }
  const result = run("inspect", matrix, "snapshot", "--matrix", "--jsonl", "--output", "report.json")
  assert.equal(result.status, 0, result.stderr)
  const lines = result.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
  const aggregate = JSON.parse(read("report.json"))
  assert.equal(lines.length, 23)
  assert.deepEqual(lines.pop(), { type: "summary", ...summary, diagnostics: [] })
  for (const [i, line] of lines.entries()) {
    assert.deepEqual(line, { type: "result", command: "inspect", ...aggregate.items[i] })
    assert.equal(line.snapshot.inputsSha256, items[i].provenance.inputsSha256)
  }
  assert.equal(run("svgx", matrix, "--matrix").status, 2)
  assert.equal(run("render", matrix, "--matrix", "--variant=x").status, 2)
  assert.equal(run("inspect", matrix, "matrix", "--matrix").status, 2)
})

test("A Rule edit changes only matching cells that differ from its target", (t) => {
  const { run, read, write } = setup(t)
  const matrix = "parallel.tsx"
  const { cells, rules } = JSON.parse(run("inspect", matrix, "matrix").stdout).result
  const targets = rules[0].targets
  assert.equal(targets.length, 12)
  const batch = () => {
    const result = run("render", matrix, "--matrix")
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout).items
  }
  const original = batch()
  const edited = run("render", matrix, "--variant", targets[0], "--set=slantStep=" + 3 * 2.4)
  assert.equal(edited.status, 0, edited.stderr)
  write(matrix, read(matrix).replace("nib * 2.2", "nib * 2.4"))
  const updated = batch()
  const changed: string[] = []
  const remaining: string[] = []
  const adjusted = JSON.parse(edited.stdout)
  assert.equal(updated.length, 22)
  for (const [i, item] of updated.entries()) {
    assert.equal(item.variantId, cells[i].variantId)
    assert.ok(cells[i].row.nib !== 6 || cells[i].row.paper !== "a6")
    if (item.svg !== original[i].svg) changed.push(item.variantId)
    const previous = item.variantId === targets[0] ? adjusted : original[i]
    if (item.svg !== previous.svg) remaining.push(item.variantId)
    assert.equal(item.svg === original[i].svg, item.provenance.geometryHash === original[i].provenance.geometryHash)
  }
  assert.deepEqual(changed, targets)
  assert.deepEqual(remaining, targets.slice(1))
})

test("Matrix rejects incompatible edits and prioritizes validation errors over late output conflicts", (t) => {
  const { cwd, run, write, read } = setup(t)
  const dir = join(cwd, "out")
  mkdirSync(dir)
  const args = ["--matrix", "--output", "out"]
  const invalid = run("render", "parallel.tsx", ...args, "--set", "nib=6")
  assert.equal(invalid.status, 2, invalid.stderr)
  assert.deepEqual(JSON.parse(invalid.stdout).items, [])
  assert.deepEqual(readdirSync(dir), [])
  write(
    "cards.tsx",
    `import {writeFileSync} from "node:fs";
    export default matrix({
    params: { n: param.int(1) }, axes: { n: [1, 2, 3, 4] },
    variantId: ({n}) => "cell" + n,
    render({n}) {
      if (n === 1) writeFileSync("out/cell2.svg", "late arrival", {flag: "wx"});
      if (n === 3) throw Error("Bad cell.");
      return <SVG canvas={Canvas(Paper.a6)} />;
    },
  });`,
  )
  const partial = run("render", "cards.tsx", ...args)
  assert.equal(partial.status, 2, partial.stderr)
  const { items, summary } = JSON.parse(partial.stdout)
  assert.deepEqual(summary, { succeeded: 2, failed: 2, exitCode: 2 })
  assert.equal(items[1].variantId, "cell2")
  assert.equal(items[1].exitCode, 6)
  assert.equal(items[2].exitCode, 2)
  assert.equal(read("out/cell2.svg"), "late arrival")
  assert.deepEqual(readdirSync(dir).toSorted(), ["cell1.svg", "cell2.svg", "cell4.svg"])
})

test("Matrix cancellation keeps installed files and skips pending writes", (t) => {
  const { cwd, run, write } = setup(t)
  mkdirSync(join(cwd, "out"))
  write(
    "cards.tsx",
    `export default matrix({
    params: { n: param.int(1) }, axes: { n: [1, 2, 3] },
    variantId: ({n}) => "cell" + n,
    render({n}) {
      if (n === 2) process.kill(process.pid, "SIGINT");
      return <SVG canvas={Canvas(Paper.a6)} />;
    },
  });`,
  )
  const result = run("render", "cards.tsx", "--matrix", "--output", "out", "--jsonl")
  assert.equal(result.status, 130, result.stderr)
  assert.equal(result.stderr, "")
  const [first, second, summary] = result.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
  assert.equal(first.exitCode, 0)
  assert.equal(second.exitCode, 130)
  assert.equal(summary.exitCode, 130)
  assert.equal(summary.failed, 1)
  assert.deepEqual(readdirSync(join(cwd, "out")), ["cell1.svg"])
})

test("Matrix preflight checks all portable names and existing files before installation", (t) => {
  const { cwd, run, write, read } = setup(t)
  const dir = join(cwd, "out")
  mkdirSync(dir)
  function render(ids: string[], ...args: string[]) {
    write(
      "cards.tsx",
      `export default matrix({
      params:{ index:param.int(0) }, axes:{ index:${JSON.stringify(ids.map((_, i) => i))} },
      variantId: ({index}) => ${JSON.stringify(ids)}[index],
      render: () => <SVG canvas={Canvas(Paper.a6)} />,
    });`,
    )
    return run("render", "cards.tsx", "--matrix", "--output", "out", ...args)
  }
  for (const ids of [
    ["OK", "ok"],
    ["OK", "con.foo"],
    ["OK", ".."],
    ["OK", "bad."],
    ["%", "é", "%C3%A9"],
  ]) {
    const result = render(ids)
    assert.equal(result.status, 6, result.stderr)
    assert.equal(JSON.parse(result.stdout).diagnostics[0].code, "output-collision")
    assert.deepEqual(JSON.parse(result.stdout).items, [])
    assert.deepEqual(readdirSync(dir), [])
  }
  const longest = "a".repeat(251)
  const failed = render(["first", longest + "b"], "--jsonl")
  assert.equal(failed.status, 6)
  assert.equal(failed.stderr, "")
  const [error, summary] = failed.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
  assert.match(error.diagnostics[0].detail, /256.*255/)
  assert.deepEqual(summary, { type: "summary", succeeded: 0, failed: 0, exitCode: 6 })
  assert.deepEqual(readdirSync(dir), [])
  write("out/final.svg", "existing")
  assert.equal(render(["first", "final"]).status, 6)
  assert.deepEqual(readdirSync(dir), ["final.svg"])
  const done = render(["%", "a%2Fb", "é", longest, "final"], "--overwrite")
  assert.equal(done.status, 0, done.stderr)
  for (const name of ["%", "a%2Fb", "%c3%a9", longest, "final"]) assert.match(read("out/" + name + ".svg"), /<svg/)
})

test("Matrix selection keeps the original identity through edits and replays without Rules", async (t) => {
  const { run, write, read } = setup(t)
  const matrix = "parallel.tsx"
  const metadata = JSON.parse(run("inspect", matrix, "matrix").stdout).result
  assert.equal(metadata.cells.length, 22)
  assert.equal(metadata.rules[0].targets.length, 12)
  const { variantId } = metadata.cells[0]
  const render = (id: string, ...edits: string[]) => JSON.parse(run("render", matrix, "--variant", id, ...edits).stdout)
  const original = render(variantId)
  const { provenance, svg } = original
  assert.equal(provenance.matrix, matrix)
  assert.equal(provenance.variantId, variantId)
  assert.equal(provenance.renderOrderIndex, 0)
  assert.match(svg, /height="6.6"/)
  const filled = render(metadata.cells[1].variantId)
  assert.equal(filled.provenance.geometryHash, provenance.geometryHash)
  assert.notEqual(filled.provenance.styleHash, provenance.styleHash)
  const params = { nib: 3, paper: "a4", slantStep: 3 * 2.2, slant: 80 }
  assert.equal(provenance.inputsSha256, await hash([variantId, params, "outlined", {}, 4]))
  const edited = render(variantId, "--set=slantStep=9")
  assert.equal(edited.provenance.variantId, variantId)
  assert.match(edited.svg, /height="9"/)
  assert.equal(render(variantId, "--set=nib=6", "--set=paper=a6").exitCode, 2)
  assert.equal(render("missing").exitCode, 2)
  assert.equal(run("svgx", matrix).status, 2)
  assert.equal(run("svgx", matrix, "--variant", variantId, "--save").status, 2)
  assert.equal(run("svgx", "label.tsx", "--variant", variantId).status, 2)
  const saved = decodeVariant({
    schemaVersion: "sumi.variant/1",
    matrix,
    variantId,
    params: { ...params, slantStep: 9 },
    precision: 4,
    profile: "outlined",
    style: {},
    provenance: edited.provenance,
  })
  write("cell.json", JSON.stringify(saved))
  assert.equal(run("svgx", "cell.json").stdout, edited.svg)
  assert.equal(run("svgx", "cell.json", "--set=slantStep=7").stdout, render(variantId, "--set=slantStep=7").svg)
  const snapshot = run("inspect", "cell.json", "snapshot", "--output", "cellbase.json")
  assert.equal(snapshot.status, 0, snapshot.stderr)
  assert.deepEqual(decodeBaseline(JSON.parse(read("cellbase.json"))).provenance, edited.provenance)
  write("cell.json", JSON.stringify({ ...saved, provenance: { ...edited.provenance, renderOrderIndex: 1 } }))
  assert.match(run("svgx", "cell.json").stderr, /replay-mismatch.*renderOrderIndex/)
})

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
      import { withStyles } from "@roktas/sumi";
      export default withStyles(guide({ slant: ${slant} }, {profile:"${selected}"}), undefined, ${JSON.stringify(style)});`,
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
    style,
    provenance,
  })
  write(file, JSON.stringify(saved))
  const first = run("render", "--variant", file)
  assert.equal(first.status, 0, first.stderr)
  assert.equal(JSON.parse(first.stdout).svg, tree.svg)
  assert.deepEqual(JSON.parse(first.stdout).provenance, { ...provenance, drawing: input })
  write(file, JSON.stringify({ ...saved, style: { ".slant": style[".slant"], ".angle": style[".angle"] } }))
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
    `import { Canvas, SVG, drawing } from "@roktas/sumi";
    import { radius } from "./size.js";
    let calls = 0;
    export default drawing({ params: {}, render() {
      if (++calls > 1) throw Error("Rendered twice.");
      return <SVG canvas={Canvas({ width: 30, height: 20 })}><circle r={radius} /></SVG>;
    }});`,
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

test("CLI Params use the Drawing schema and fingerprint serialized Paper values", (t) => {
  const { run } = setup(t)
  const input = "label.tsx"
  const custom = '{"width":105,"height":148,"name":"a6","unit":"mm"}'
  const preset = JSON.parse(run("render", input).stdout)
  const sheet = JSON.parse(run("render", input, "--set", "paper=" + custom).stdout)
  assert.equal(preset.svg, sheet.svg)
  assert.notEqual(preset.provenance.inputsSha256, sheet.provenance.inputsSha256)
  assert.equal(
    preset.provenance.inputsSha256,
    sha('[null,{"landscape":false,"paper":"a6","position":"left"},null,{},4]'),
  )
  const values = ["--set=paper=a5", "--set=landscape=true", "--set=position=right"]
  const svg = run("svgx", input, ...values).stdout
  assert.match(svg, /width="210mm" height="148mm"/)
  assert.match(svg, /cx="205"/)
  assert.equal(JSON.parse(run("inspect", input, "snapshot", ...values).stdout).snapshot.canvas.trim.width, 210)
  for (const arg of ["paper=A5", "paper={", "paper={}", "landscape=1", "position=top", "position=true"]) {
    const result = run("render", input, "--set", arg)
    assert.equal(result.status, 2, arg)
    assert.equal(JSON.parse(result.stdout).diagnostics[0].code, "invalid-input")
  }
})

test("render and svgx agree byte for byte and fingerprint the original files", (t) => {
  const { run, read, write } = setup(t)
  const svg = read("pacman.svg")
  const rendered = run("render", "pacman.tsx")
  assert.equal(rendered.status, 0, rendered.stderr)
  assert.equal(rendered.stderr, "")
  assert.equal(rendered.stdout, run("render", "pacman.tsx").stdout)
  const result = JSON.parse(rendered.stdout)
  assert.equal(result.svg, svg)
  assert.equal(result.complete, true)
  const original = ["dots.tsx", "pacman.tsx"].map((path) => [path, sha(read(path))])
  assert.equal(result.provenance.sourceSha256, sha(JSON.stringify(original)))
  assert.equal(result.provenance.inputsSha256, sha("[null,{},null,{},4]"))
  assert.equal(run("svgx", "pacman.tsx").stdout, svg)
  write("dots.tsx", read("dots.tsx") + "\n")
  const changed = JSON.parse(run("render", "pacman.tsx").stdout)
  assert.notEqual(changed.provenance.sourceSha256, result.provenance.sourceSha256)
  assert.equal(changed.provenance.geometryHash, result.provenance.geometryHash)
  assert.match(run("svgx", "spread.tsx").stdout, /<use id="copy" xlink:href="#dot"\/>/)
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

test("One pitch edit changes only the two displaced dots", (t) => {
  const { run, read, write } = setup(t)
  write("pacman.tsx", read("pacman.tsx").replace("const pitch = 18", "const pitch = 20"))
  const edited = run("svgx", "pacman.tsx")
  assert.equal(edited.status, 0, edited.stderr)
  assert.equal(edited.stdout, read("pacman.svg").replace('x="18"', 'x="20"').replace('x="36"', 'x="40"'))
})

test("svgx installs complete files and protects inputs, hard links and symlinks", (t) => {
  const { run, read, write, cwd } = setup(t)
  const save = ["svgx", "pacman.tsx", "--save"]
  write("pacman.svg", "existing")
  assert.equal(run(...save).status, 6)
  assert.equal(read("pacman.svg"), "existing")
  const installed = run(...save, "--overwrite")
  assert.equal(installed.status, 0, installed.stderr)
  assert.equal(installed.stdout, "")
  assert.equal(read("pacman.svg"), run("svgx", "pacman.tsx").stdout)
  linkSync(join(cwd, "dots.tsx"), join(cwd, "alias.svg"))
  symlinkSync("pacman.tsx", join(cwd, "link.svg"))
  write("other.js", "export default 0;")
  const names = readdirSync(cwd)
  for (const path of ["pacman.tsx", "dots.tsx", "alias.svg", "link.svg", "other.js"]) {
    const bad = run("render", "pacman.tsx", "--output", path, "--overwrite")
    assert.equal(bad.status, 6)
    assert.equal(JSON.parse(bad.stdout).diagnostics[0].code, "output-error")
  }
  assert.deepEqual(readdirSync(cwd), names)
  const output = JSON.parse(run("render", "pacman.tsx", "--output=copy.svg").stdout)
  assert.equal(output.bytes, Buffer.byteLength(read("copy.svg")))
  assert.equal(output.svg, undefined)
})

test("A local SVG import supplies text and protects the input from overwrite", (t) => {
  const { run, write, read } = setup(t)
  const text = 'throw Error("data");\n'
  write("data.svg", text)
  write("sheet.svgx", 'import xml from "./data.svg"\n<SVG size={xml.length} />')
  const result = run("render", "sheet.svgx")
  assert.equal(result.status, 0, result.stderr)
  assert.match(JSON.parse(result.stdout).svg, new RegExp('width="' + text.length + 'mm"'))
  const docs = run("inspect", "sheet.svgx", "doc")
  assert.equal(docs.status, 0, docs.stderr)
  assert.deepEqual(JSON.parse(docs.stdout).result.modules, [])
  assert.equal(run("render", "sheet.svgx", "--output=data.svg", "--overwrite").status, 6)
  assert.equal(read("data.svg"), text)
  write("data.svg", text.toUpperCase())
  const changed = JSON.parse(run("render", "sheet.svgx").stdout)
  const original = JSON.parse(result.stdout)
  assert.equal(changed.svg, original.svg)
  assert.notEqual(changed.provenance.sourceSha256, original.provenance.sourceSha256)
})

test("A missing SVG identifies the asset and its importing module", (t) => {
  const { run, write } = setup(t)
  write("sheet.svgx", 'import xml from "./missing.svg"\n<SVG size={xml.length} />')
  const result = run("render", "sheet.svgx")
  assert.equal(result.status, 6)
  const [error] = JSON.parse(result.stdout).diagnostics
  assert.equal(error.code, "input-read-error")
  assert.match(error.detail, /sheet\.svgx.*missing\.svg/)
})

test("A local alias cannot load SVG data as executable code", (t) => {
  const { run, write, cwd } = setup(t)
  write("data.svg", "export default 1;")
  symlinkSync("data.svg", join(cwd, "alias.ts"))
  write(
    "import.tsx",
    'import width from "./alias.js"; import {SVG,Canvas} from "@roktas/sumi"; export default <SVG canvas={Canvas({width,height:1})}/>;',
  )
  const result = run("render", "import.tsx")
  assert.equal(result.status, 2)
  assert.equal(JSON.parse(result.stdout).diagnostics[0].code, "invalid-input")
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
  assert.deepEqual(frame.geometryBboxMm, { x: 0.4, y: 0.4, w: 89.2, h: 59.2 })
  assert.deepEqual(frame.strokeBboxMm, { x: 0, y: 0, w: 90, h: 60 })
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
  assert.equal(plotter.penDownMm, laser.cutLengthMm)
  assert.equal(print.minStrokeMm, 0.12)
  assert.ok(Math.abs(print.minMarginMm + 0.2) < 1e-10)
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
  assert.deepEqual(inspect("distance(#a.left, #b)"), [{ ...pair, distanceMm: 6 }])
  assert.deepEqual(inspect("distance(#a.left,#b,ink)"), [{ ...pair, distanceMm: 4 }])
  assert.deepEqual(inspect("overlaps(.dot)"), [{ ...pair, overlaps: false }])
  assert.deepEqual(inspect("overlaps(#frame,#b)"), [{ a: "#frame", b: "#b", overlaps: true }])
  assert.deepEqual(inspect("contains(#frame,.dot)"), [
    { a: "#frame", b: "#a.left", contains: true },
    { a: "#frame", b: "#b", contains: true },
  ])
  assert.deepEqual(inspect("distance(#name,#b)"), [{ a: "#name", b: "#b", distanceMm: "needs-dom" }])
  const { plotter, laser, print } = inspect("inventory")
  assert.equal(plotter.passes, 2)
  assert.equal(laser.closedCount, 2)
  assert.ok(Math.abs(laser.cutLengthMm - 24 * Math.PI) < 1e-10)
  assert.equal(print.minStrokeMm, 2)
  assert.equal(print.inkBoundsMm, "incomplete")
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

test("Bad modules, arguments, and validation have deterministic diagnostics", (t) => {
  const { run, write, read } = setup(t)
  write("bad.tsx", read("spread.tsx").replace("r={3}", 'stroke-wdith="2"'))
  const invalid = run("svgx", "bad.tsx")
  assert.equal(invalid.status, 2)
  assert.equal(invalid.stdout, "")
  assert.match(invalid.stderr, /stroke-wdith/)
  for (const args of [
    ["--precision=101"],
    ["--save"],
    ["--precision", "0", "--precision=0"],
    ["--overwrite"],
    ["--jsonl=true"],
  ]) {
    assert.equal(run("render", "pacman.tsx", ...args).status, 2)
  }
  const preflight = run("render", "--jsonl", "--precision=101", "pacman.tsx")
  assert.equal(preflight.status, 2)
  assert.equal(preflight.stderr, "")
  const [failure, summary] = preflight.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
  assert.equal(failure.type, "error")
  assert.deepEqual(summary, { type: "summary", succeeded: 0, failed: 1, exitCode: 2 })
  const bad = run("render", "--jsonl", "bad.tsx")
  assert.equal(bad.stderr, "")
  assert.deepEqual(
    bad.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line).type),
    ["error", "summary"],
  )
  write("dots.ts", "export const x=0;")
  assert.equal(JSON.parse(run("render", "pacman.tsx").stdout).diagnostics[0].code, "ambiguous-import")
  write("wrong.tsx", 'export default <svg width="20" />;')
  assert.equal(JSON.parse(run("render", "wrong.tsx").stdout).diagnostics[0].code, "invalid-input")
  write("bad.svg", read("spread.tsx"))
  assert.equal(run("svgx", "bad.svg").status, 2)
  write("draw", "#!/usr/bin/env svgx\n" + read("spread.tsx"))
  const draw = run("svgx", "draw")
  assert.equal(draw.status, 0, draw.stderr)
  assert.equal(draw.stdout, run("svgx", "spread.tsx").stdout)
})

test("derender preserves library bytes on stdout and disk and never replaces an input", (t) => {
  const { run, read, write } = setup(t)
  write("page.SVG", sample)
  const args = ["derender", "page.SVG", "--target", "#ZIGZ"]
  const expected = decompile(sample, { target: "#ZIGZ" })
  const inline = run(...args)
  assert.equal(inline.status, 0, inline.stderr)
  assert.equal(JSON.parse(inline.stdout).tsx, expected)
  const file = run(...args, "--output", "cut.tsx")
  assert.equal(file.status, 0)
  const report = JSON.parse(file.stdout)
  assert.equal(report.output, "cut.tsx")
  assert.equal(report.bytes, Buffer.byteLength(expected))
  assert.equal(report.tsx, undefined)
  assert.equal(read("cut.tsx"), expected)
  for (const path of ["page.SVG", "cut.tsx"]) {
    assert.equal(run(...args, "--output", path, "--overwrite").status, 6)
  }
  assert.equal(read("page.SVG"), sample)
  const meta = JSON.parse(run("inspect", "page.SVG", "meta").stdout)
  assert.equal(meta.result.provenance, null)
  assert.equal(meta.result.canvas.unit, "mm")
  assert.deepEqual(meta.result.canvas.localToMm, [1, 0, 0, 1, 0, 0])
  assert.equal(meta.result.canvas.mmToPDF[3], -72 / 25.4)
  assert.equal(run("inspect", "page.SVG", "--set", "x=1").status, 2)
  assert.equal(run("render", "page.SVG").status, 2)
})

test("derender rejects invalid flags and unsafe data before writing TSX", (t) => {
  const { run, write, read } = setup(t)
  write("page.svg", '<svg><g id="g1"/></svg>')
  write("bad.svg", '<svg><use href="file:///tmp/x.svg"/></svg>')
  assert.match(JSON.parse(run("derender", "page.svg", "--keep", "ids").stdout).tsx, /g1/)
  write("untouched", "ok")
  for (const args of [
    ["page.svg", "--target", "#absent"],
    ["page.svg", "--keep", "all"],
    ["page.svg", "--precision", "4"],
    ["page.svg", "--set", "x=1"],
    ["bad.svg"],
    ["pacman.tsx"],
  ]) {
    const failure = run("derender", ...args, "--output", "untouched", "--overwrite")
    assert.equal(failure.status, 2)
    assert.equal(JSON.parse(failure.stdout).tsx, undefined)
    assert.equal(read("untouched"), "ok")
  }
  const bad = run("derender", "page.svg", "--jsonl")
  assert.equal(bad.status, 2)
  assert.equal(JSON.parse(bad.stdout).diagnostics[0].code, "invalid-flag")
  assert.equal(JSON.parse(run("derender", "bad.svg").stdout).diagnostics[0].code, "invalid-input")
  assert.equal(run("derender", "missing.svg").status, 6)
})

test("Crop uses trim millimeters and retains the original viewport for relative lengths", (t) => {
  const { run, write } = setup(t)
  write(
    "detail.tsx",
    `export default <SVG canvas={Canvas({width:100,height:60,margin:4,bleed:2,scale:50})}>
    <rect width="50%" height="100%"/>
  </SVG>`,
  )
  const args = ["render", "detail.tsx"]
  const result = run(...args, "--crop=10,20,5,4,8")
  assert.equal(result.status, 0, result.stderr)
  const { crop, svg, provenance } = JSON.parse(result.stdout)
  assert.deepEqual(crop, { x: 10, y: 20, width: 5, height: 4, zoom: 8 })
  assert.deepEqual(provenance, JSON.parse(run(...args).stdout).provenance)
  assert.match(svg, /width="40mm" height="32mm" viewBox="300 800 250 200"/)
  assert.match(svg, /width="5200" height="3200" viewBox="-300 -300 5200 3200"/)
  assert.match(svg, /width="50%" height="100%"/)
  for (const value of ["0,1,2", "1,2,-1,2", "1,2,3,4,0", "NaN,0,1,2"])
    assert.equal(run(...args, "--crop=" + value).status, 2)
  assert.equal(run(...args, "--proof", "--crop=0,0,1,1").status, 2)
})

test("Crop preserves screened SVG metadata, private attributes and the original pixel viewport", (t) => {
  const { run, write } = setup(t)
  write(
    "imported.tsx",
    decompile(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:_="urn:test" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" _:width="12" width="1in" height="0.5in" style="fill:red">
    <metadata><rdf:RDF><rdf:Description rdf:about=""/></rdf:RDF></metadata>
    <rect id="guide.left" x="48" width="48" height="48"/>
  </svg>`),
  )
  const result = run("render", "imported.tsx", "--crop=12.7,0,12.7,12.7,2")
  assert.equal(result.status, 0, result.stderr)
  const { svg } = JSON.parse(result.stdout)
  assert.match(svg, /viewBox="48 0 48 48"/)
  assert.match(svg, /width="25.4mm"/)
  assert.match(svg, /^<svg[^>]*>\s*<metadata>[\s\S]*?<\/metadata>\s*<svg\s/)
  assert.match(svg, /_:width="12"/)
  assert.match(svg, /style="fill:red"/)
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
      schemaVersion: "sumi.variant/2",
      drawing: "poster",
      precision: 4,
      params: { unit: 1, title: "👩‍🔬", aspect: [16, 9] },
      style: {},
      named: { ink: "#000080", opacity: 40 },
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
  const first = render("ink.svgx", "--variant=mark", "--style=ink=navy", "--style=opacity=40")
  write(
    "saved.json",
    JSON.stringify({
      schemaVersion: "sumi.variant/2",
      matrix: "ink.svgx",
      variantId: "mark",
      precision: 4,
      params: {},
      profile: null,
      style: {},
      named: { ink: "#000080", opacity: 40 },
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
