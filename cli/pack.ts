import { execFileSync } from "node:child_process"
import { cpSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import pkg from "#manifest" with { type: "json" }

const build = ".local/var/js/build/"
const destination = resolve(".local/var/js/pkg")
mkdirSync(destination, { recursive: true })
mkdirSync(".local/tmp", { recursive: true })
const stage = mkdtempSync(".local/tmp/package.")
try {
  const { scripts: _scripts, devDependencies: _dev, files: _files, private: _private, ...manifest } = pkg
  const prefix = "./" + build
  function relative(_key: string, value: unknown) {
    return typeof value === "string" && value.startsWith(prefix) ? "./" + value.slice(prefix.length) : value
  }
  for (const name of ["lib", "cli"]) cpSync(join(build, name), join(stage, name), { recursive: true })
  // register installs Node hooks on import and has no exported values.
  writeFileSync(join(stage, "cli/loader/register.d.ts"), "export {}\n")
  cpSync("etc/editors", join(stage, "etc/editors"), { recursive: true })
  cpSync("etc/agents/skills/sumi", join(stage, "skills/sumi"), { recursive: true })
  for (const file of ["LICENSE", "README.md"]) copyFileSync(file, join(stage, file))
  writeFileSync(join(stage, "package.json"), JSON.stringify(manifest, relative, 2) + "\n")
  execFileSync("npm", ["pack", "--pack-destination", destination], { cwd: stage, stdio: "inherit" })
} finally {
  rmSync(stage, { recursive: true, force: true })
}
