import { spawnSync } from "node:child_process"
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { separate } from "../loader/svgx.js"
import { detail } from "../error.js"

function tool(name: string): { command: string; prefix: string[] } {
  const staged = resolve(".local/var/js/node_modules", name, "bin", name)
  if (existsSync(staged)) return { command: process.execPath, prefix: [staged] }
  const local = createRequire(resolve("package.json"))
  try {
    return { command: process.execPath, prefix: [join(dirname(local.resolve(name + "/package.json")), "bin", name)] }
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "MODULE_NOT_FOUND")) throw error
    return { command: name, prefix: [] }
  }
}

function format(file: string, code: string): string {
  const { input } = separate(code)
  const bin = tool("oxfmt")
  const result = spawnSync(bin.command, [...bin.prefix, "--no-ignore", "--stdin-filepath=" + file + ".tsx"], {
    input,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(result.stderr.replaceAll(file + ".tsx", file))
  const output = result.stdout
  // Oxfmt protects JSX with a leading semicolon. Only SVGX's final expression has its own boundary.
  const last = separate(output).program.body.at(-1)
  if (
    last?.type === "ExpressionStatement" &&
    last.start != null &&
    (last.expression.type === "JSXElement" || last.expression.type === "JSXFragment") &&
    output.slice(last.start - 1, last.start + 1) === ";<"
  ) {
    const bare = output.slice(0, last.start - 1) + output.slice(last.start)
    const expression = separate(bare).program.body.at(-1)
    if (expression?.type === "ExpressionStatement" && expression.expression.type === last.expression.type) return bare
  }
  return output
}

function lint(files: Map<string, string>) {
  const temp = mkdtempSync(join(tmpdir(), "oxlint."))
  function cleanup(signal: NodeJS.Signals) {
    rmSync(temp, { recursive: true, force: true })
    process.kill(process.pid, signal)
  }
  process.once("SIGINT", cleanup)
  process.once("SIGTERM", cleanup)
  try {
    const names = new Map<string, string>()
    for (const [file, code] of files) {
      const path = join(temp, names.size + ".tsx")
      names.set(path, file)
      writeFileSync(path, separate(code).input)
    }
    const config = existsSync(".oxlintrc.json") ? ["--config", ".oxlintrc.json"] : []
    const bin = tool("oxlint")
    const result = spawnSync(bin.command, [...bin.prefix, "--no-ignore", "--format=unix", ...config, ...names.keys()], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    })
    if (result.error) throw result.error
    if (result.stderr) process.stderr.write(result.stderr)
    for (const line of result.stdout.split(/\r?\n/)) {
      const path = /^(.*?):\d+:\d+: /.exec(line)?.[1]
      const file = path && names.get(path)
      if (path && file) console.log(file + line.slice(path.length))
      else if (line) console.log(line)
    }
    process.exitCode = result.status ?? 1
  } finally {
    process.off("SIGINT", cleanup)
    process.off("SIGTERM", cleanup)
    rmSync(temp, { recursive: true, force: true })
  }
}

function main() {
  const {
    values,
    positionals: [action, ...paths],
  } = parseArgs({
    options: { check: { type: "boolean" }, stdin: { type: "boolean" } },
    allowPositionals: true,
  })
  if (
    (action !== "lint" && action !== "format") ||
    !paths.length ||
    (values.stdin && paths.length !== 1) ||
    (values.check && (action !== "format" || values.stdin))
  )
    throw new Error("Expected format [--check] or lint and SVGX paths.")
  const files = new Map<string, string>()
  for (const path of paths) {
    if (values.stdin) {
      files.set(path, readFileSync(0, "utf8"))
      continue
    }
    const inputs = statSync(path).isDirectory()
      ? globSync("**/*.svgx", { cwd: path, exclude: ["**/node_modules/**", "**/.local/**"] }).map((name) =>
          join(path, name),
        )
      : [path]
    for (const file of inputs) {
      if (!file.endsWith(".svgx")) throw new Error("Expected an SVGX file.")
      files.set(file, readFileSync(file, "utf8"))
    }
  }
  if (!files.size) throw new Error("No SVGX files found.")
  if (action === "lint") return lint(files)
  for (const [file, code] of files) {
    const output = format(file, code)
    if (values.stdin) process.stdout.write(output)
    else if (code !== output) {
      if (values.check) {
        console.error(file)
        process.exitCode = 1
      } else writeFileSync(file, output)
    }
  }
}

try {
  main()
} catch (error) {
  console.error(detail(error))
  process.exitCode = 2
}
