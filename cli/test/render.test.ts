import assert from "node:assert/strict"
import { linkSync, readdirSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { decompile } from "@elifba/sumi/derender"
import { test } from "node:test"
import { setup, sha } from "./harness.ts"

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
    'import width from "./alias.js"; import { SVG, Canvas } from "@elifba/sumi"; export default <SVG canvas={Canvas({width,height:1})}/>;',
  )
  const result = run("render", "import.tsx")
  assert.equal(result.status, 2)
  assert.equal(JSON.parse(result.stdout).diagnostics[0].code, "invalid-input")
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
  const ambiguous = run("render", "pacman.tsx", "--output", "--jsonl")
  assert.equal(JSON.parse(ambiguous.stdout).diagnostics[0].code, "invalid-flag")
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
