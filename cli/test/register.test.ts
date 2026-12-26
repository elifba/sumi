import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { test } from "node:test"
import { setup } from "./harness.ts"

test("The Node register hook resolves a dynamic SVGX import with the Prelude", (t) => {
  const { cwd, write } = setup(t)
  write("dots.svgx", "export const Dot=()=> <circle r={3}/>;")
  write("row.svgx", 'const { Dot } = await import("dots")\n<SVG size={20}><Dot/></SVG>')
  const code = 'import row from "./row.svgx"; import { exportSVG } from "@elifba/sumi"; console.log(exportSVG(row))'
  const result = execFileSync(
    process.execPath,
    ["--import", "@elifba/sumi/register", "--input-type=module", "-e", code],
    { cwd, encoding: "utf8" },
  )
  assert.match(result, /<circle r="3"/)
})
