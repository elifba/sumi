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
  const { scripts: _scripts, devDependencies: _dev, files: _files, ...manifest } = pkg
  for (const name of ["lib", "cli"]) cpSync(join(build, name), join(stage, name), { recursive: true })
  cpSync("cli/editor", join(stage, "cli/editor"), { recursive: true })
  cpSync("doc/skills/sumi", join(stage, "skills/sumi"), { recursive: true })
  for (const file of ["LICENSE", "README.md"]) copyFileSync(file, join(stage, file))
  writeFileSync(join(stage, "package.json"), JSON.stringify(manifest, null, 2).replaceAll("./" + build, "./") + "\n")
  execFileSync("npm", ["pack", "--pack-destination", destination], { cwd: stage, stdio: "inherit" })
} finally {
  rmSync(stage, { recursive: true, force: true })
}
