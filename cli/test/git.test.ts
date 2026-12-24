import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, symlinkSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { test, type TestContext } from "node:test"
import pkg from "#manifest" with { type: "json" }
import { setup, repository } from "./setup.ts"

function checkout(t: TestContext, format: string) {
  const fixtures = setup(t)
  const cwd = resolve(fixtures.cwd, "repo")
  return { ...fixtures, ...repository(cwd, format) }
}

const page = `import {x} from "./point.js";
export default drawing({params:{offset:param.mm(1)},render({offset}){return <SVG canvas={Canvas(Paper.a6)}>
  <circle id="mark" cx={x+offset} cy={5} r={1}/>
</SVG>}});`

for (const format of ["sha1", "sha256"])
  test("Git baselines use the historical transitive imports in a " + format + " repository", (t) => {
    const { run, write, commit, state } = checkout(t, format)
    write("repo/page.tsx", page)
    write("repo/point.ts", 'export {x} from "./value.js";')
    write("repo/value.ts", "export const x=2;")
    write("repo/.gitattributes", "value.ts export-ignore\n")
    write(
      "repo/cards.ts",
      'import drawing from "./page.js"; export default matrix({drawing,axes:{offset:[1,2]},variantId:({offset})=>"card"+offset});',
    )
    commit()
    write("repo/value.ts", "export const x=6;")
    const before = state()
    const args = ["repo/page.tsx", "--baseline=git:HEAD"]
    const result = run("diff", ...args)
    assert.equal(result.status, 0, result.stderr)
    const { diff } = JSON.parse(result.stdout)
    assert.equal(diff.verdict, "geometry-changed")
    assert.equal(diff.moved[1].dx, 4)
    const changed = run("verify", ...args, "--lock=#mark", "--set=offset=3")
    assert.equal(changed.status, 5, changed.stderr)
    assert.equal(run("verify", "repo/cards.ts", "--matrix", "--baseline=git:HEAD", "--lock=card2#mark").status, 5)
    assert.equal(run("verify", "repo/cards.ts", "--variant=card1", "--baseline=git:HEAD", "--lock=#mark").status, 5)
    const current = run("render", "repo/page.tsx", "--set=offset=3", "--precision=6")
    assert.equal(current.status, 0, current.stderr)
    const { provenance } = JSON.parse(current.stdout)
    write(
      "saved.json",
      JSON.stringify({
        schemaVersion: "sumi.variant/1",
        drawing: provenance.drawing,
        precision: 6,
        params: { offset: 3 },
        profile: null,
        style: {},
        provenance,
      }),
    )
    const saved = run("diff", "saved.json", "--baseline=git:HEAD")
    assert.equal(saved.status, 0, saved.stderr)
    assert.equal(JSON.parse(saved.stdout).diff.moved[1].dx, 4)
    write("repo/value.ts", "export const x=7;")
    assert.match(run("diff", "saved.json", "--baseline=git:HEAD").stderr, /replay-mismatch/)
    assert.match(run("diff", "repo/page.tsx", "--baseline=git:absent").stderr, /missing-baseline/)
    assert.deepEqual(state(), before)
  })

test("Historical imports cannot fall back to a live file or follow an escaping path", (t) => {
  const { run, write, commit, cwd } = checkout(t, "sha1")
  write("repo/page.tsx", page)
  write("outside.ts", "export const x=9;")
  write("repo/escape.tsx", page.replace("./point.js", "../outside.ts"))
  write(
    "repo/absolute.tsx",
    page.replace("./point.js", pathToFileURL(resolve(cwd, "outside.ts")).href.replace("file:", "FILE:")),
  )
  symlinkSync(resolve(cwd, "outside.ts"), join(cwd, "repo/alias.ts"))
  write("repo/link.tsx", page.replace("./point.js", "./alias.ts"))
  commit()
  write("repo/point.ts", "export const x=3;")
  for (const file of ["page", "escape", "absolute", "link"]) {
    const result = run("diff", "repo/" + file + ".tsx", "--baseline=git:HEAD")
    assert.equal(result.status, 2, result.stderr)
    assert.match(result.stderr, /module-load-error/)
  }
})

test("Cancellation removes the private checkout and leaves the index, worktrees and output intact", (t) => {
  const { cwd, write, commit, state, read } = checkout(t, "sha1")
  write("repo/page.tsx", 'process.kill(process.pid,"SIGTERM");\n' + page)
  write("repo/point.ts", "export const x=2;")
  commit()
  write("repo/page.tsx", page)
  write("report.json", "original")
  const before = state()
  const temp = resolve(cwd, "temp")
  mkdirSync(temp)
  const result = spawnSync(
    resolve(pkg.bin.sumi),
    ["diff", "repo/page.tsx", "--baseline=git:HEAD", "--output=report.json", "--overwrite"],
    { cwd, env: { ...process.env, TMPDIR: temp }, encoding: "utf8" },
  )
  assert.equal(result.status, 130, result.stderr)
  assert.equal(JSON.parse(result.stdout).diagnostics[0].code, "cancelled")
  assert.equal(read("report.json"), "original")
  assert.deepEqual(readdirSync(temp), [])
  assert.deepEqual(state(), before)
})
