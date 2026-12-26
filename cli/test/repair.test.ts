import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { test } from "node:test"
import { decodeVariant } from "@elifba/sumi/wire"
import pkg from "#manifest" with { type: "json" }
import { setup } from "./harness.ts"

const sheet = `export default SVG({
 params:{x:param.mm(2),y:param.mm(2)},
 canvas:Canvas(Paper.a6),
 checks:[limit("x"),limit("y"),{id:"fit",scope:"scene",title:"Fit",run({params:{x,y}}){
 return {status:x+y>12?"fail":"pass",targets:["#mark"],detail:"Sum",measured:{value:x+y,unit:"mm"}}
 }}]
},({x,y})=><circle id="mark" cx={x} cy={y} r={1}/>);
function limit(id){return {id,title:id,scope:"scene",run({params}){
 const value=params[id];
 return {status:value>=7?"pass":"fail",targets:["#mark"],detail:"Minimum",measured:{value,unit:"mm"},
 suggest:[{label:"Raise",patch:{params:{[id]:7}}}]}
}}}`

test("A static Drawing can combine different Style properties on one selector and replay the result", (t) => {
  const { run, write, read } = setup(t)
  write("dot.tsx", `export default <SVG canvas={Canvas(Paper.a6)}><circle id="dot" cx={4} cy={4} r={1}/></SVG>;`)
  write(
    "paint.ts",
    `import {policy} from "@elifba/sumi/audit";
  export default policy(["stroke","fill"].map(id=>({
    id,title:id,scope:"scene",run({scene}){
      const color=scene.snapshot().nodes[1].style[id];
      return {status:color==="red"?"pass":"fail",targets:["#dot"],detail:"Expected red",
        measured:{value:color==="red"?1:0,unit:"matches"},
        suggest:[{label:"Color",patch:{rules:{"#dot":{[id]:"red"}}}}]}
    }
  })));`,
  )
  const result = run("verify", "dot.tsx", "--policy=paint.ts", "--fix", "--output=paint.json")
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(decodeVariant(JSON.parse(read("paint.json"))).rules, { "#dot": { stroke: "red", fill: "red" } })
  const replay = run("verify", "paint.json", "--policy=paint.ts")
  assert.equal(replay.status, 0, replay.stderr)
})

test("A repair selects the first safe alternative for each Finding", (t) => {
  const { write, read, run } = setup(t)
  write(
    "page.tsx",
    sheet
      .replace('limit("y"),', "")
      .replace(
        'suggest:[{label:"Raise"',
        'suggest:[{label:"Lower",patch:{params:{x:1}}},{label:"Larger",patch:{params:{x:8}}},{label:"Raise"',
      ),
  )
  const result = run("verify", "page.tsx", "--fix", "--output=page.json")
  assert.equal(result.status, 0, result.stderr)
  assert.equal(decodeVariant(JSON.parse(read("page.json"))).params.x, 8)
})

test("Two individually safe repairs must also pass in combination", (t) => {
  const { write, read, run } = setup(t)
  write("page.tsx", sheet)
  write("report.json", "original")
  const result = run("verify", "page.tsx", "--fix", "--output=report.json", "--overwrite")
  assert.equal(result.status, 4, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(report.patched, false)
  assert.equal(report.variant, undefined)
  assert.ok(report.findings[0].suggest[0].safe && report.findings[1].suggest[0].safe)
  assert.equal(report.diagnostics.at(-1).code, "repair-rejected")
  assert.equal(read("report.json"), "original")
  assert.equal(read("page.tsx"), sheet)
})

test("Repaired Variants preserve precision, rebase paths and replay from a third directory", (t) => {
  const { write, read, run, cwd } = setup(t)
  for (const dir of ["src", "out", "other"]) mkdirSync(join(cwd, dir))
  write("src/page.tsx", sheet.replace("x+y>12", "x+y>16"))
  const render = run("render", "src/page.tsx", "--precision=6")
  const provenance = { ...JSON.parse(render.stdout).provenance, drawing: "page.tsx" }
  write(
    "src/v.json",
    JSON.stringify({
      schemaVersion: "sumi.variant/1",
      drawing: "page.tsx",
      provenance,
      params: { x: 2, y: 2 },
      profile: null,
      style: {},
      rules: {},
      precision: 6,
    }),
  )
  const args = ["verify", "src/v.json", "--fix", "--output=out/fixed.json"]
  const fixed = run(...args)
  assert.equal(fixed.status, 0, fixed.stderr)
  const saved = decodeVariant(JSON.parse(read("out/fixed.json")))
  assert.deepEqual(JSON.parse(fixed.stdout).variant, saved)
  assert.equal(saved.precision, 6)
  assert.deepEqual(saved.params, { x: 7, y: 7 })
  assert.ok("drawing" in saved && saved.drawing === "../src/page.tsx")
  const replay = spawnSync(
    resolve(pkg.bin.sumi),
    ["verify", "../out/fixed.json", "--fix", "--output=../out/fixed.json"],
    { cwd: join(cwd, "other"), encoding: "utf8" },
  )
  assert.equal(replay.status, 0, replay.stderr)
  assert.equal(JSON.parse(replay.stdout).patched, false)
  assert.equal(run(...args).status, 6)
  const locked = run(...args, "--overwrite", "--baseline=src/page.tsx", "--lock=#mark")
  assert.equal(locked.status, 4, locked.stderr)
  assert.equal(JSON.parse(locked.stdout).patched, false)
  assert.deepEqual(JSON.parse(read("out/fixed.json")), saved)
})

test("Only a declared measurable improvement can leave a repaired Check failing", (t) => {
  const { write, run, read } = setup(t)
  const partial = sheet.replace("[id]:7", "[id]:5")
  write("page.tsx", partial)
  assert.equal(JSON.parse(run("verify", "page.tsx", "--fix").stdout).patched, false)
  write("page.tsx", partial.replace("id,title:id", "id,title:id,improves:(a,b)=>a.value<b.value"))
  const result = run("verify", "page.tsx", "--fix", "--output=partial.json")
  assert.equal(result.status, 4, result.stderr)
  assert.equal(JSON.parse(result.stdout).patched, true)
  assert.deepEqual(decodeVariant(JSON.parse(read("partial.json"))).params, { x: 5, y: 5 })
})

test("Assembly repairs update every affected cell and require whole-set coverage", (t) => {
  const { run, write, read } = setup(t)
  const args = ["verify", "pair.tsx", "--fix"]
  const fixed = run(...args, "--matrix", "--jsonl")
  assert.equal(fixed.status, 0, fixed.stderr)
  const lines = fixed.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
  for (const [index, id] of ["front", "back"].entries()) {
    const cell = lines[index]
    assert.equal(cell.patched, true)
    assert.equal(cell.variant.variantId, id)
    assert.equal(decodeVariant(cell.variant).params.width, 9)
    write("cell.json", JSON.stringify(cell.variant))
    assert.equal(run("render", "cell.json").status, 0)
  }
  assert.equal(lines[2].setFindings[0].status, "pass")
  assert.equal(lines[3].patched, true)
  assert.equal(run(...args, "--matrix", "--output=ignored.json").status, 2)
  write("out.json", "original")
  const single = run(...args, "--variant=front", "--output=out.json", "--overwrite")
  assert.equal(single.status, 3, single.stderr)
  assert.equal(JSON.parse(single.stdout).patched, false)
  assert.equal(read("out.json"), "original")
  write(
    "press.ts",
    `import {policy} from "@elifba/sumi/audit";
  export default policy([{id:"width",scope:"scene",title:"Width",run({params:{width}}){
    return {status:width===9?"pass":"fail",targets:["#tab"],detail:"Tab width",measured:{value:width,unit:"mm"},
      suggest:[{label:"Narrow the tab",patch:{params:{width:9}}}]}
  }}]);`,
  )
  const partial = run(...args, "--variant=front", "--policy=press.ts", "--output=out.json", "--overwrite")
  assert.equal(partial.status, 4, partial.stderr)
  const original = JSON.parse(partial.stdout)
  assert.deepEqual(original.uncertifiedChecks, ["fit"])
  assert.equal(original.findings.at(-1).suggest[0].safe, false)
  assert.equal(original.patched, false)
  assert.equal(read("out.json"), "original")
})

test("The same Param name can belong to independent cells or one shared assembly", (t) => {
  const { run, write } = setup(t)
  write(
    "press.ts",
    `import {policy} from "@elifba/sumi/audit";
 export default policy([{id:"width",scope:"scene",title:"Minimum",run({scene,params:{width}}){
   const key=scene.nodes[1].stableKey, min=key==="#front"?60:90;
   return {status:width>=min?"pass":"fail",detail:"Minimum",measured:{value:width,unit:"mm"},targets:[key],
   suggest:[{label:"Widen",patch:{params:{width:min}}}]}
 }}]);`,
  )
  const common = `const params={width:param.mm(10)};
 const render=id=>({width})=><SVG canvas={Canvas(Paper.a4)}><rect id={id} width={width} height={5}/></SVG>;`
  write(
    "parts.tsx",
    common +
      `export default matrix({drawings:{front:SVG({params,canvas:Canvas(Paper.a4)},({width})=><rect id="front" width={width} height={5}/>),back:SVG({params,canvas:Canvas(Paper.a4)},({width})=><rect id="back" width={width} height={5}/>)}});`,
  )
  write(
    "assembly.tsx",
    common + `export default matrix({kind:"assembly",params,drawings:{front:render("front"),back:render("back")}});`,
  )
  const args = ["--fix", "--matrix", "--policy=press.ts"]
  const independent = run("verify", "parts.tsx", ...args)
  assert.equal(independent.status, 0, independent.stderr)
  const { items } = JSON.parse(independent.stdout)
  assert.equal(items[0].variant.params.width, 60)
  assert.equal(items[1].variant.params.width, 90)
  const conflict = run("verify", "assembly.tsx", ...args, "--jsonl")
  assert.equal(conflict.status, 4, conflict.stderr)
  const [first, second, summary] = conflict.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
  assert.equal(first.patched, false)
  assert.equal(second.patched, false)
  assert.equal(summary.patched, false)
  assert.equal(summary.diagnostics.at(-1).code, "repair-rejected")
  assert.equal(conflict.stderr, "")
})
