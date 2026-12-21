import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"

export const cwd = resolve(".local/var/js/site")
export const run = (file: string, ...args: string[]) => execFileSync(file, args, { cwd, stdio: "inherit" })
const files = ["package.json", "package-lock.json"]
function current(name: string) {
  const target = resolve(cwd, name)
  return existsSync(target) && readFileSync(target).equals(readFileSync(resolve("doc/site", name)))
}
if (
  process.env.ALEF_UI ||
  !files.every(current) ||
  !existsSync(resolve(cwd, "node_modules/svelte/compiler/index.js"))
) {
  mkdirSync(cwd, { recursive: true })
  for (const name of files) copyFileSync(resolve("doc/site", name), resolve(cwd, name))
  if (process.env.ALEF_UI)
    run("npm", "install", "--offline", "--package-lock-only", "--no-audit", "--no-fund", resolve(process.env.ALEF_UI))
  run("npm", "ci", "--prefer-offline", "--no-bin-links", "--no-fund", "--no-audit")
}
