import assert from "node:assert/strict"
import { decompile } from "@elifba/sumi/derender"
import { sample } from "../../lib/test/consumer/imports.ts"
import { test } from "node:test"
import { setup } from "./harness.ts"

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
