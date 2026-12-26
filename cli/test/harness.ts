import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { resolve, join } from "node:path"
import type { TestContext } from "node:test"
import pkg from "#manifest" with { type: "json" }

export const sha = (content: string) => createHash("sha256").update(content).digest("hex")

export function setup(t: TestContext) {
  mkdirSync(".local/tmp", { recursive: true })
  const cwd = mkdtempSync(".local/tmp/render.")
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  cpSync("lib/test/consumer", cwd, { recursive: true })
  const read = (name: string) => readFileSync(join(cwd, name), "utf8")
  const write = (name: string, text: string) => writeFileSync(join(cwd, name), text)
  function run(...args: string[]) {
    const bin = args[0] === "svgx" ? pkg.bin.svgx : pkg.bin.sumi
    const result = spawnSync(resolve(bin), bin === pkg.bin.svgx ? args.slice(1) : args, { cwd, encoding: "utf8" })
    assert.ifError(result.error)
    return result
  }
  return { cwd, read, write, run }
}

export function repository(cwd: string, format: string) {
  mkdirSync(cwd)
  function git(...args: string[]) {
    return execFileSync(
      "git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "user.name=Sumi",
        "-c",
        "user.email=sumi@example.org",
        ...args,
      ],
      { cwd, encoding: "utf8" },
    )
  }
  git("init", "-q", "--object-format=" + format)
  function commit() {
    git("add", ".")
    git("commit", "-qm", "test: record the reference drawing")
  }
  function state() {
    return { index: readFileSync(join(cwd, ".git/index")), worktrees: git("worktree", "list", "--porcelain") }
  }
  return { commit, state }
}
