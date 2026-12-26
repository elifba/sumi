import assert from "node:assert/strict"
import { resolve } from "node:path"
import { test } from "node:test"
import { decodeDiff } from "@elifba/sumi/wire"
import { setup } from "./harness.ts"

test("The Inspect guide tracks the crown and each tick after a rise change", (t) => {
  const { run } = setup(t)
  const input = resolve("doc/examples/bezier.svgx")
  for (const [file, ...flags] of [["original.svg"], ["raised.svg", "--set", "rise=10"]] as const) {
    const render = run("render", input, ...flags, "--output", file)
    assert.equal(render.status, 0, render.stderr)
  }
  const result = run("diff", "original.svg", "raised.svg")
  assert.equal(result.status, 0, result.stderr)
  const diff = decodeDiff(JSON.parse(result.stdout).diff)
  assert.deepEqual(diff.unresolved, [])
  assert.equal(diff.moved.find((node) => node.stableKey === "#crown")?.dy, -2)
})

test("Diff accepts only one comparison form and rejects scoped sequence Locks before loading", (t) => {
  const { run, write } = setup(t)
  write("trap.ts", "throw Error('loaded');")
  for (const flags of [
    ["a.ts", "--baseline=b.ts"],
    ["a.ts", "--sequence"],
    ["--sequence", "--baseline=a.ts"],
    ["a.ts", "--set=x=1"],
    ["--sequence", "--lock=front"],
    ["--sequence", "--lock=front#tab"],
    ["a.ts", "--variant=front"],
    ["a.ts", "--matrix"],
    ["--sequence", "--sequence"],
    [],
  ]) {
    const bad = run("diff", "trap.ts", ...flags)
    assert.equal(bad.status, 2)
    assert.doesNotMatch(bad.stderr, /loaded/)
  }
})

test("Snapshot baselines preserve full-precision Locks and protect the reference file", (t) => {
  const { run, read, write } = setup(t)
  const sheet = (x: number) =>
    write(
      "page.tsx",
      `export default <SVG canvas={Canvas(Paper.a6)}><line id="cut" x1={${x}} x2={4} y1={1} y2={2} transform="scale(1000)" /></SVG>;`,
    )
  sheet(0.01)
  const input = "page.tsx"
  const saved = run("inspect", input, "snapshot", "--output=a.json")
  assert.equal(saved.status, 0, saved.stderr)
  const ref = JSON.parse(read("a.json"))
  const args = ["diff", input, "--baseline=a.json", "--lock=#cut"]
  assert.equal(run(...args).status, 0)
  sheet(0.01004)
  const change = run(...args, "--output=report.json")
  assert.equal(change.status, 5, change.stderr)
  assert.equal(read("report.json"), change.stdout)
  const report = decodeDiff(JSON.parse(change.stdout).diff)
  assert.deepEqual(report.lockViolations, [{ target: "#cut", reason: "geometry-changed" }])
  assert.equal(run(...args, "--output=a.json", "--overwrite").status, 6)
  assert.deepEqual(JSON.parse(read("a.json")), ref)
  for (const data of [ref.snapshot, { ...ref, provenance: null }]) {
    write("a.json", JSON.stringify(data))
    assert.equal(run("diff", input, "--baseline=a.json").status, 0)
    assert.match(run(...args).stderr, /missing-baseline/)
  }
  for (const snapshot of [
    { ...ref.snapshot, inputsSha256: undefined },
    { ...ref.snapshot, sourceSha256: "0".repeat(64) },
    { ...ref.snapshot, unknown: true },
  ]) {
    write("a.json", JSON.stringify({ ...ref, snapshot }))
    assert.match(run(...args).stderr, /invalid-input/)
  }
  assert.equal(run("diff", input, "a.json").status, 2)
})

test("Adjacent Matrix pairs preserve identity, order, failure payloads and JSON Lines parity", (t) => {
  const { run, read, write } = setup(t)
  const args = ["diff", "parallel.tsx", "--sequence", "--lock=#band"]
  const result = run(...args, "--jsonl", "--output=pairs.json")
  assert.equal(result.status, 5, result.stderr)
  assert.equal(result.stderr, "")
  const lines = result.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
  const { items, summary } = JSON.parse(read("pairs.json"))
  assert.deepEqual(summary, { succeeded: 18, failed: 3, exitCode: 5 })
  assert.deepEqual(lines.pop(), { type: "summary", ...summary, diagnostics: [] })
  assert.equal(lines.length, 21)
  for (const [index, item] of items.entries()) {
    assert.deepEqual(lines[index], { type: item.ok ? "result" : "error", command: "diff", ...item })
    assert.equal(item.index, index)
    if (index) assert.equal(item.a, items[index - 1].b)
    assert.equal(decodeDiff(item.diff).mode, "sequence")
  }
  write("single.ts", 'import drawing from "./label.js"; export default matrix({drawing,axes:{landscape:[true]}});')
  const empty = run("diff", "single.ts", "--sequence")
  assert.equal(empty.status, 0, empty.stderr)
  assert.deepEqual(JSON.parse(empty.stdout).items, [])
})

test("SVG pairs stay on the data path and keep incomplete reports", (t) => {
  const { run, read, write } = setup(t)
  write("a.svg", '<svg xmlns="http://www.w3.org/2000/svg"><text>Hi</text></svg>')
  const result = run("diff", "a.svg", "a.svg", "--output=out.json")
  assert.equal(result.status, 3, result.stderr)
  assert.equal(read("out.json"), result.stdout)
  assert.equal(JSON.parse(result.stdout).diff.mode, "inkscape")
  const baseline = run("diff", "a.svg", "--baseline=a.svg")
  assert.equal(JSON.parse(baseline.stdout).diff.mode, "baseline")
  write("b.svg", '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>')
  assert.equal(run("diff", "a.svg", "b.svg").status, 2)
})
