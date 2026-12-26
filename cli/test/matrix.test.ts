import assert from "node:assert/strict"
import { mkdirSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { hash } from "@elifba/sumi/scene"
import { decodeVariant } from "@elifba/sumi/wire"
import { decodeBaseline } from "../src/baseline.ts"
import { test } from "node:test"
import { setup } from "./harness.ts"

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
    rules: {},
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
