import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import pkg from "#manifest" with { type: "json" }
import { latency } from "./latency.tsx"

console.log("Node", latency())
const bundle = execFileSync("bun", ["build", "cli/test/latency.tsx", "--target=browser"], { encoding: "utf8" })
const { chromium }: typeof import("playwright") = createRequire(resolve(pkg.bin.moyo))("playwright")
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const result = await page.evaluate(async (source) => {
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
    const module: typeof import("./latency.tsx") = await import(url)
    return module.latency()
  }, bundle)
  console.log("Chromium", result)
} finally {
  await browser.close()
}
