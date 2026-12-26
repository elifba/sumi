import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { test } from "node:test"
import { element, renderSVG } from "@elifba/sumi/core"
import { exportPNG, BackendUnavailableError } from "@elifba/sumi/export"
import pkg from "#manifest" with { type: "json" }
import { setup } from "./harness.ts"

function dimensions(png: Buffer) {
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a")
  return [png.readUInt32BE(16), png.readUInt32BE(20)]
}

test("A host rasterizer receives validated SVG and must match the requested size", async () => {
  const sheet = element("svg", { width: "210mm", height: "297mm" })
  await assert.rejects(
    exportPNG(sheet, {
      rasterize: async () => {
        throw new BackendUnavailableError("Missing encoder.")
      },
    }),
    { code: "backend-unavailable" },
  )
  let calls = 0
  const rasterize = async (svg: string, width: number, height: number) => {
    calls++
    assert.match(svg, /<svg /)
    assert.deepEqual([width, height], [204, 288])
    return new Uint8Array()
  }
  await assert.rejects(exportPNG(sheet, { rasterize, height: 100000 }), RangeError)
  await assert.rejects(exportPNG(sheet, { rasterize, height: 288 }), /invalid PNG/)
  assert.equal(calls, 1)
})

test("PNG validates the SVG, dimensions and output before invoking a host", async (t) => {
  const { cwd, run, read, write } = setup(t)
  await assert.rejects(
    exportPNG(element("svg", { width: 10, height: 10, children: element("use", { href: "#missing" }) })),
    TypeError,
  )
  await assert.rejects(exportPNG(element("svg", { width: 10, height: 10 }), { dpi: 0 }), RangeError)
  const sheet = element("svg", { width: 10, height: 10 })
  await assert.rejects(exportPNG(sheet, { width: 1.5 }), RangeError)
  // @ts-expect-error JavaScript callers can supply conflicting options.
  await assert.rejects(exportPNG(sheet, { dpi: 96, height: 10 }), RangeError)
  const input = "pacman.tsx"
  assert.equal(run("render", input, "--format=png").status, 2)
  assert.equal(run("render", input, "--output=file.svg", "--format=png").status, 2)
  write("out.png", "keep")
  const missing = spawnSync(
    process.execPath,
    [resolve(pkg.bin.sumi), "render", input, "--output=out.png", "--overwrite"],
    {
      cwd,
      encoding: "utf8",
      env: { ...process.env, PATH: "" },
    },
  )
  assert.equal(missing.status, 6, missing.stderr)
  assert.equal(JSON.parse(missing.stdout).diagnostics[0].code, "backend-unavailable")
  assert.equal(read("out.png"), "keep")
  const pdf = run("render", input, "--output=out.pdf")
  assert.equal(pdf.status, 6)
  assert.equal(JSON.parse(pdf.stdout).diagnostics[0].code, "backend-unavailable")
})

test("The host encoder writes reproducible PNGs for drawings, svgx and Matrix Proofs", async (t) => {
  const { error } = spawnSync("rsvg-convert", ["--version"])
  if (error && "code" in error && error.code === "ENOENT") return t.skip("No rsvg-convert on PATH.")
  assert.ifError(error)
  const { cwd, run, write } = setup(t)
  const file = (path: string) => readFileSync(join(cwd, path))
  const result = run("render", "pacman.tsx", "--output=face.png")
  assert.equal(result.status, 0, result.stderr)
  const png = file("face.png")
  assert.deepEqual(dimensions(png), [180, 90])
  assert.equal(JSON.parse(result.stdout).bytes, png.length)
  write(
    "sheet.tsx",
    `export default <SVG canvas={Canvas({width:100,height:60,margin:4,bleed:2,scale:50})}>
    <rect x={2500} width="50%" height="100%" fill="red"/>
  </SVG>`,
  )
  const crop = run("render", "sheet.tsx", "--crop=60,20,5,4,8", "--output=detail.png")
  assert.equal(crop.status, 0, crop.stderr)
  assert.deepEqual(dimensions(file("detail.png")), [152, 121])
  const proof = run("render", "sheet.tsx", "--proof", "--paper=a4", "--output=proof.png")
  assert.equal(proof.status, 0, proof.stderr)
  assert.deepEqual(dimensions(file("proof.png")), [794, 1123])
  write(
    "solid.tsx",
    `export default <SVG canvas={Canvas({width:40,height:32})}>
    <rect width="100%" height="100%" fill="red"/>
  </SVG>`,
  )
  assert.equal(run("render", "solid.tsx", "--output=solid.png").status, 0)
  assert.deepEqual(file("detail.png"), file("solid.png"))
  const saved = run("svgx", "pacman.tsx", "--format=png", "--save")
  assert.equal(saved.status, 0, saved.stderr)
  assert.equal(saved.stdout, "")
  assert.deepEqual(file("pacman.png"), png)
  assert.equal(run("svgx", "pacman.tsx", "--format=png", "--save").status, 6)
  assert.deepEqual(
    dimensions(Buffer.from(await exportPNG(element("svg", { width: "1in", height: "36pt" }), { dpi: 144 }))),
    [144, 72],
  )
  assert.deepEqual(
    dimensions(Buffer.from(await exportPNG(element("svg", { width: "1in", height: "36pt" }), { width: 73 }))),
    [73, 37],
  )
  mkdirSync(join(cwd, "out.svg"))
  write(
    "cards.tsx",
    `export default matrix({
    params:{n:param.int(1)},axes:{n:[1,2]},variantId:({n})=>"card"+n,
    render:({n})=><SVG canvas={Canvas({width:76.2,height:25.4})}><circle cx={30} cy={10} r={n}/></SVG>
  });`,
  )
  const batch = run("render", "cards.tsx", "--matrix", "--output=out.svg", "--format=png", "--proof")
  assert.equal(batch.status, 0, batch.stderr)
  assert.deepEqual(readdirSync(join(cwd, "out.svg")).toSorted(), ["card1.png", "card2.png"])
  for (const item of JSON.parse(batch.stdout).items) {
    assert.match(item.proof.tag, /^M1 [0-9a-f]{16}$/)
    assert.deepEqual(dimensions(file(item.output)), [288, 96])
    assert.equal(item.bytes, file(item.output).length)
  }
})

test("PNG reuses only the original rendered image and dimensions", async () => {
  const image = renderSVG(element("svg", { width: 10, height: 5 }))
  assert.equal(Reflect.set(image.root.attrs, "height", "1000"), false)
  const rasterize = async (svg: string, width: number, height: number) => {
    assert.equal(svg, image.svg)
    assert.deepEqual([width, height], [20, 10])
    return new Uint8Array()
  }
  await assert.rejects(exportPNG(image, { width: 20, rasterize }), /invalid PNG/)
  await assert.rejects(exportPNG({ ...image, svg: "<svg/>" }, { rasterize }), /result of renderSVG/)
  await assert.rejects(exportPNG(image, { precision: 4, rasterize }), /render options/)
})
