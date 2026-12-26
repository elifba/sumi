import assert from "node:assert/strict"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { convertUnit } from "@elifba/sumi"
import { hash } from "@elifba/sumi/scene"
import { apply } from "@elifba/sumi/geometry"
import { setup } from "./harness.ts"

test("Proof keeps the clean Matrix selection and hashes the printed appearance separately", async (t) => {
  const { run } = setup(t)
  const matrix = "parallel.tsx"
  const args = ["render", matrix, "--matrix", "--set=slantStep=7", "--precision=6"]
  const clean = JSON.parse(run(...args).stdout).items[0]
  const printed = JSON.parse(run(...args, "--profile=filled").stdout).items[0]
  const batch = run(...args, "--proof", "--profile=filled")
  assert.equal(batch.status, 0, batch.stderr)
  const item = JSON.parse(batch.stdout).items[0]
  assert.deepEqual(item.provenance, clean.provenance)
  const { sumiVersion, geometryHash, styleHash, variantId } = clean.provenance
  const { printedStyleHash, profile, tag } = item.proof
  assert.equal(profile, "filled")
  assert.equal(printedStyleHash, printed.provenance.styleHash)
  assert.notEqual(printedStyleHash, styleHash)
  const digest = await hash([{ matrix, variantId }, sumiVersion, geometryHash, styleHash, "filled", printedStyleHash])
  assert.equal(tag, "M1 " + digest.slice(0, 16))
  assert.ok(item.svg.includes("<title>" + tag + "</title>"))
  assert.match(item.svg, /fill: #dbeafe/)
  const single = [
    "render",
    matrix,
    "--variant",
    variantId,
    "--set=slantStep=7",
    "--precision=6",
    "--profile=filled",
    "--proof",
  ]
  assert.equal(JSON.parse(run(...single).stdout).svg, item.svg)
  const larger = run(...single, "--paper=a3")
  assert.equal(larger.status, 0, larger.stderr)
  const framed = JSON.parse(larger.stdout)
  assert.deepEqual(framed.provenance, item.provenance)
  assert.equal(framed.proof.tag, tag)
  assert.equal(framed.proof.printedStyleHash, printedStyleHash)
  assert.deepEqual(framed.proof.localToMm, item.proof.localToMm)
  assert.match(framed.svg, /width="297mm" height="420mm" viewBox="-43.5 -61.5 297 420"/)
  assert.deepEqual(framed.proof.markers, [
    { x: -39.5, y: -57.5 },
    { x: 249.5, y: -57.5 },
    { x: 249.5, y: 354.5 },
    { x: -39.5, y: 354.5 },
  ])
  const pdf = apply(framed.proof.mmToPDF, framed.proof.markers[3])
  assert.ok(Math.abs(pdf.x - convertUnit(4, "mm", "pt")) < 1e-8)
  assert.ok(Math.abs(pdf.y - pdf.x) < 1e-8)
  const point = apply(framed.proof.pdfToMm, pdf)
  assert.ok(Math.abs(point.x + 39.5) < 1e-8 && Math.abs(point.y - 354.5) < 1e-8)
  assert.equal(run("svgx", matrix, "--proof").status, 2)
})

test("Proof maps asymmetric trim and bleed in all Canvas units without moving artwork", (t) => {
  const { run, write } = setup(t)
  for (const unit of ["mm", "cm", "in", "pt", "px"] as const) {
    const local = (mm: number) => convertUnit(mm, "mm", unit)
    const scale = unit === "cm" ? 50 : 1
    const canvas = {
      scale,
      width: local(80),
      height: local(40),
      unit,
      margin: [3, 4, 5, 7].map(local),
      bleed: [6, 7, 8, 9].map(local),
    }
    write(
      "sheet.tsx",
      `export default <SVG canvas={Canvas(${JSON.stringify(canvas)})}>
      <circle cx={${local(-3) * scale}} cy={${local(1) * scale}} r={${local(1) * scale}}/></SVG>;`,
    )
    const result = run("render", "sheet.tsx", "--proof", "--precision=8")
    assert.equal(result.status, 0, result.stderr)
    const { proof, svg, provenance } = JSON.parse(result.stdout)
    assert.equal(proof.profile, null)
    assert.equal(proof.printedStyleHash, provenance.styleHash)
    assert.deepEqual(
      proof.markers.map(({ x, y }: { x: number; y: number }) => [Math.round(x), Math.round(y)]),
      [
        [-5, -2],
        [83, -2],
        [83, 44],
        [-5, 44],
      ],
    )
    const { localToMm, mmToLocal, mmToPDF, pdfToMm } = proof
    const rects = Array.from(
      String(svg).matchAll(
        /<rect\s+x="([^"]+)"\s+y="([^"]+)"\s+width="([^"]+)"\s+height="([^"]+)"\s+fill="(black|white)"/g,
      ),
    )
    assert.equal(rects.length, 5)
    for (const [index, [, x, y, w, h, fill]] of rects.entries()) {
      assert.equal(fill, index === 4 ? "white" : "black")
      assert.equal(w, h)
      assert.ok(Math.abs(Number(w) - local(index === 4 ? 1 : 3) * scale) < 1e-7)
      const center = { x: Number(x) + Number(w) / 2, y: Number(y) + Number(h) / 2 }
      const marker = proof.markers[index % 4]
      const mapped = apply(localToMm, center)
      const pdf = apply(mmToPDF, marker)
      const roundtrip = apply(mmToLocal, apply(pdfToMm, pdf))
      assert.ok(Math.hypot(mapped.x - marker.x, mapped.y - marker.y) < 1e-6)
      assert.ok(Math.hypot(roundtrip.x - center.x, roundtrip.y - center.y) < 1e-6)
    }
    const clean = JSON.parse(run("render", "sheet.tsx", "--precision=8").stdout)
    assert.ok(svg.startsWith(clean.svg.split("</svg>")[0]))
  }
})

test("Proof marks stay in physical coordinates under an independent viewBox", (t) => {
  const { run, write } = setup(t)
  write(
    "scaled.svgx",
    '<SVG size={[100,60]} viewBox={[10,20,1000,600]}><Style rules={{rect:{strokeWidth:2},path:{dash:"solid"}}}/></SVG>',
  )
  const out = run("render", "scaled.svgx", "--proof")
  assert.equal(out.status, 0, out.stderr)
  const { svg, proof } = JSON.parse(out.stdout)
  assert.match(svg, /transform="matrix\(10 0 0 10 10 20\)"/)
  assert.deepEqual(apply(proof.localToMm, { x: 50, y: 60 }), { x: 4, y: 4 })
})

test("Separate Proof paper confines unmeasured ink to the original bleed at full scale", (t) => {
  const { run, write, read } = setup(t)
  write(
    "label.tsx",
    `export default <SVG width={14.8} height={21} unit="cm" scale={10}
    origin="center" bleed={[0.2,0.3,0.4,0.5]}>
    <Style rules={{"*":{overflow:"visible"}}}/>
    <text id="ProofBounds" x="50%" y="50%">Unknown</text>
  </SVG>`,
  )
  const args = ["render", "label.tsx", "--proof"]
  assert.equal(run(...args).status, 3)
  const result = run(...args, "--paper=a4")
  assert.equal(result.status, 0, result.stderr)
  const { svg, proof } = JSON.parse(result.stdout)
  assert.match(svg, /width="210mm" height="297mm" viewBox="-105 -148.5 210 297"/)
  assert.match(svg, /clip-path="url\(#ProofBoundsX\)"/)
  assert.match(svg, /<rect x="-79" y="-107" width="156" height="216"/)
  assert.match(svg, /<svg [^>]*width="156" height="216" viewBox="-79 -107 156 216"/)
  assert.match(svg, /x="50%" y="50%"/)
  assert.deepEqual(proof.markers[0], { x: -27, y: -39.5 })
  assert.deepEqual(apply(proof.localToMm, { x: 0, y: 0 }), { x: 74, y: 105 })
  write("out.svg", "keep")
  const small = run(...args, "--paper=a5", "--output=out.svg", "--overwrite")
  assert.equal(small.status, 2)
  assert.match(small.stderr, /Insufficient clear space/)
  assert.equal(read("out.svg"), "keep")
  assert.equal(run("render", "label.tsx", "--paper=a4").status, 2)
  assert.equal(run(...args, "--paper=name").status, 2)
  assert.equal(run(...args, "--paper=a4", "--crop=0,0,20,20").status, 2)
})

test("Separate Proof paper reserves 6 mm beyond each edge of the original bleed", (t) => {
  const { run, write } = setup(t)
  for (const [left, status] of [
    [4, 0],
    [4.1, 2],
  ]) {
    write(
      "edge.tsx",
      `export default <SVG width={190} height={285} bleed={[0,0,0,${left}]}>
      <rect width="100%" height="100%"/>
    </SVG>`,
    )
    const result = run("render", "edge.tsx", "--proof", "--paper=a4")
    assert.equal(result.status, status, result.stderr)
  }
})

test("Proof rejects known conflicts and preserves the destination", (t) => {
  const { run, write, read } = setup(t)
  write("out.svg", "keep")
  write("plain.tsx", "export default <SVG canvas={Canvas(Paper.a6)}/>;")
  const coarse = run("render", "plain.tsx", "--proof", "--precision=0", "--output=out.svg", "--overwrite")
  assert.equal(coarse.status, 2)
  assert.match(coarse.stderr, /precision/)
  for (const [width, height, bleed, content] of [
    [48, 30, 0, ""],
    [80, 12, 0, ""],
    [80, 30, 4, "<rect x={38} y={24} width={2} height={1}/>"],
    [80, 30, 6, "<circle cx={-1} cy={-1} r={8}/>"],
    [80, 30, 0, '<Style rules={{rect:{fill:"red"}}}/>'],
  ]) {
    write(
      "small.tsx",
      `export default <SVG canvas={Canvas({width:${width},height:${height},bleed:${bleed}})}>${content}</SVG>;`,
    )
    const result = run("render", "small.tsx", "--proof", "--output=out.svg", "--overwrite")
    assert.equal(result.status, 2, result.stderr)
    assert.equal(JSON.parse(result.stdout).diagnostics[0].code, "validation-error")
    assert.equal(read("out.svg"), "keep")
  }
})

test("Unknown Proof clearance preserves an existing cell and allows subsequent files", (t) => {
  const { cwd, write, read, run } = setup(t)
  mkdirSync(join(cwd, "out"))
  write("out/first.svg", "keep")
  write(
    "cards.tsx",
    `export default matrix({
    kind:"assembly",params:{},drawings:{
      first:()=> <SVG canvas={Canvas(Paper.a6)}><text x={20} y={20}>Unknown</text></SVG>,
      second:()=> <SVG canvas={Canvas(Paper.a6)}><circle cx={20} cy={20} r={1}/></SVG>
    }
  });`,
  )
  const result = run("render", "cards.tsx", "--matrix", "--proof", "--overwrite", "--output=out")
  assert.equal(result.status, 3, result.stderr)
  const [first, second] = JSON.parse(result.stdout).items
  assert.equal(first.complete, false)
  assert.ok(first.provenance.geometryHash)
  assert.equal(first.diagnostics[0].code, "incomplete-proof")
  assert.match(JSON.stringify(first.diagnostics), /text/)
  for (const name of ["proof", "svg", "output", "bytes"]) assert.ok(!(name in first))
  assert.equal(read("out/first.svg"), "keep")
  assert.equal(second.complete, true)
  assert.equal(second.bytes, Buffer.byteLength(read(second.output)))
  assert.ok(read(second.output).includes(second.proof.tag))
  assert.deepEqual(second.proof.markers, [
    { x: 4, y: 4 },
    { x: 101, y: 4 },
    { x: 101, y: 144 },
    { x: 4, y: 144 },
  ])
  const single = run("render", "cards.tsx", "--variant=first", "--proof")
  assert.equal(single.status, 3)
  assert.equal(JSON.parse(single.stdout).diagnostics[0].code, "incomplete-proof")
})

test("Known Proof conflicts identify the painted element and reserved region", (t) => {
  const { write, run } = setup(t)
  write("mark.svgx", '<SVG paper="a4"><rect id="patch" width={10} height={10}/></SVG>')
  const result = run("render", "mark.svgx", "--proof")
  assert.equal(result.status, 2)
  assert.match(result.stderr, /#patch.*top left/)
})

test("Proof omits identity transform on pixel sheets and preserves root source metadata", (t) => {
  const { write, run } = setup(t)
  write(
    "px.tsx",
    'export default <SVG canvas={Canvas({ width: 300, height: 200, unit: "px" })}><circle cx={150} cy={100} r={1}/></SVG>;',
  )
  const result = run("render", "px.tsx", "--proof")
  assert.equal(result.status, 0, result.stderr)
  const svg = JSON.parse(result.stdout).svg as string
  assert.doesNotMatch(svg, /matrix\(1 0 0 1 0 0\)/)
})
