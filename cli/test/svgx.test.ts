import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { relative, resolve } from "node:path"
import { test } from "node:test"
import { setup } from "./setup.ts"

test("SVGX shares implicit, named and explicit exports across the loader, mapper and CLI", (t) => {
  const { cwd, run, read, write } = setup(t)
  write("dot.svgx", "export function Dot({ r }: { r: number }) { return <circle r={r} /> }")
  mkdirSync(resolve(cwd, "parts"))
  write("parts/circles.svgx", 'export { Dot } from "../dot"')
  write(
    "sheet.svgx",
    'import { Dot } from "parts/circles"\nconst radius = 4\n\n<SVG size={10}><Dot r={radius} /></SVG>',
  )
  write("entry.svgx", 'import sheet from "./sheet.svgx"\nexport default sheet')
  write("bare.svgx", "<SVG size={10}><circle r={4} /></SVG>")
  const nodes = JSON.parse(run("inspect", "bare.svgx", "nodes").stdout).result
  assert.equal(nodes[0].source.columnNumber, 1)
  assert.equal(nodes[1].source.columnNumber, 16)
  const result = run("svgx", "entry.svgx")
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /<circle r="4"/)
  assert.equal(JSON.parse(run("render", "sheet.svgx").stdout).svg, result.stdout)
  assert.equal(run("svgx", "sheet.svgx", "--save").status, 0)
  assert.equal(read("sheet.svg"), result.stdout)
  assert.equal(run("svgx", "sheet.svgx", "--output", "entry.svgx", "--overwrite").status, 6)
  write(
    "tsconfig.json",
    JSON.stringify({
      extends: relative(cwd, resolve("tsconfig.json")),
      compilerOptions: {
        rootDir: ".",
        paths: {
          "@roktas/sumi": [relative(cwd, resolve(".local/var/js/build/lib/index.d.ts"))],
          "@roktas/sumi/jsx-runtime": [relative(cwd, resolve(".local/var/js/build/lib/core/jsx/runtime.d.ts"))],
        },
        noEmit: true,
        allowImportingTsExtensions: true,
      },
      contentMappers: [{ package: relative(cwd, resolve(".")) }],
      include: ["**/*.svgx", relative(cwd, resolve(".local/var/js/build/lib/prelude.d.ts"))],
    }),
  )
  const check = () =>
    spawnSync(resolve(".local/var/js/node_modules/typescript/bin/tsc"), ["--runExternalCode", "--pretty", "false"], {
      cwd,
      encoding: "utf8",
    })
  write("asset.svg", "<svg/>")
  write("asset.svgx", 'import xml from "./asset.svg"\n<SVG size={xml.length} />')
  const valid = check()
  assert.equal(valid.status, 0, valid.stdout + valid.stderr)
  write("sheet.svgx", read("sheet.svgx").replace("r={radius}", 'r="four"'))
  assert.match(check().stdout, /sheet\.svgx\(4,21\): error TS2322/)
})

test("Only SVGX prefers a sibling over a package of the same name", (t) => {
  const { cwd, run, write } = setup(t)
  mkdirSync(resolve(cwd, "node_modules/dot"), { recursive: true })
  write("node_modules/dot/index.js", "export const radius = 2")
  const source = 'import { radius } from "dot"\nexport default <SVG size={10}><circle r={radius} /></SVG>'
  write("entry.svgx", source)
  write("entry.tsx", source)
  assert.match(run("svgx", "entry.svgx").stdout, /<circle r="2"/)
  write("dot.svgx", "export const radius = 4")
  assert.match(run("svgx", "entry.svgx").stdout, /<circle r="4"/)
  assert.match(run("svgx", "entry.tsx").stdout, /<circle r="2"/)
})

test("SVGX formatting and lint preserve source coordinates and the final JSX boundary", (t) => {
  const { cwd, run, read, write } = setup(t)
  const file = resolve(cwd, "drawing.svgx")
  const tools = (...args: string[]) =>
    spawnSync(process.execPath, [resolve(".local/var/js/build/cli/tools.js"), ...args, file], { encoding: "utf8" })
  write("drawing.svgx", "const unused=1\nconst n=4 // radius\n\n<SVG size={10}><circle r={n}/></SVG>")
  const before = run("svgx", "drawing.svgx")
  assert.equal(before.status, 0, before.stderr)
  assert.equal(tools("format", "--check").status, 1)
  assert.equal(tools("format").status, 0)
  assert.equal(tools("format", "--check").status, 0)
  assert.match(read("drawing.svgx"), /^<SVG size=\{10\}>$/m)
  assert.equal(run("svgx", "drawing.svgx").stdout, before.stdout)
  const lint = tools("lint")
  assert.equal(lint.status, 1)
  assert.match(lint.stdout, /drawing\.svgx:1:7: .*unused/)
})

test("One pitch edit changes only the two displaced dots", (t) => {
  const { run, read, write } = setup(t)
  write("pacman.tsx", read("pacman.tsx").replace("const pitch = 18", "const pitch = 20"))
  const edited = run("svgx", "pacman.tsx")
  assert.equal(edited.status, 0, edited.stderr)
  assert.equal(edited.stdout, read("pacman.svg").replace('x="18"', 'x="20"').replace('x="36"', 'x="40"'))
})
