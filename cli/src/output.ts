import {
  lstatSync,
  statSync,
  linkSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
  openSync,
  readSync,
  readFileSync,
  closeSync,
  realpathSync,
} from "node:fs"
import { dirname, join } from "node:path"
import { Failure, detail } from "./error.js"
import type { Sources } from "./loader/resolve.js"
import { canonical } from "#codec"
import type { SourceLocation } from "@elifba/sumi/core"
import type { Cell, Finding } from "@elifba/sumi/matrix"

export type Diagnostic = { code: string; detail: string; target?: string; source?: SourceLocation }

function script(path: string): boolean {
  if (/\.(?:svgx|tsx?|m?js)$/i.test(path)) return true
  const fd = openSync(path, "r")
  try {
    const data = Buffer.alloc(4096)
    const size = readSync(fd, data)
    const start = data.subarray(0, size).toString()
    if (!start.startsWith("#!")) return false
    const complete = size < data.length || /[\r\n]/.test(start)
    return /^#![^\r\n]*\bsvgx\b/.test(complete ? start : readFileSync(path, "utf8"))
  } finally {
    closeSync(fd)
  }
}

export function preflight(path: string, overwrite: boolean, files: Sources): void {
  try {
    const dest = lstatSync(path, { throwIfNoEntry: false })
    if (dest) {
      if (!dest.isFile() || files.has(realpathSync(path)) || script(path))
        throw new Failure("output-error", "Cannot replace this destination.", 6)
      for (const file of files.keys()) {
        const { dev, ino } = statSync(file)
        if (dev === dest.dev && ino === dest.ino) throw new Failure("output-error", "Cannot replace a source file.", 6)
      }
      if (!overwrite) throw new Failure("output-exists", "The output file already exists.", 6)
    }
  } catch (error) {
    if (error instanceof Failure) throw error
    throw new Failure("output-error", detail(error), 6)
  }
}

export function install(path: string, content: string | Uint8Array, overwrite: boolean, files: Sources): void {
  preflight(path, overwrite, files)
  try {
    const temp = mkdtempSync(join(dirname(path), ".sumi-"))
    try {
      const artifact = join(temp, "artifact")
      writeFileSync(artifact, content, { flush: true })
      if (overwrite) renameSync(artifact, path)
      else linkSync(artifact, path)
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  } catch (error) {
    if (error instanceof Failure) throw error
    const exists = error instanceof Error && "code" in error && error.code === "EEXIST"
    throw new Failure(exists ? "output-exists" : "output-error", detail(error), 6)
  }
}

export function response(
  command: string,
  payload: object,
  error?: Failure,
): { ok: boolean; command: string; exitCode: number; diagnostics: Diagnostic[] } {
  const exitCode = error?.exitCode ?? 0
  const diagnostics: Diagnostic[] = error
    ? [
        {
          code: error.code,
          detail: error.message,
          ...(error.target !== undefined && { target: error.target }),
          ...(error.source !== undefined && { source: error.source }),
        },
      ]
    : []
  return { ok: !error, command, exitCode, diagnostics, ...payload }
}

export function report(command: string, jsonl: boolean, payload: object, error?: Failure, rejection?: string): void {
  const result = response(command, payload, error)
  if (rejection) result.diagnostics.push({ code: "repair-rejected", detail: rejection })
  const { exitCode } = result
  if (jsonl) {
    console.log(JSON.stringify({ type: error ? "error" : "result", ...result }))
    console.log(JSON.stringify({ type: "summary", succeeded: error ? 0 : 1, failed: error ? 1 : 0, exitCode }))
  } else console.log(JSON.stringify(result))
}

export function diagnostic(code: string, message: string): void {
  console.error(
    code + " " + message.replace(/[\p{Cc}]/gu, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")),
  )
}

export type Item = Omit<ReturnType<typeof response>, "command"> & { index: number } & (
    | { variantId: string }
    | { a: string; b: string }
  )
function clusters(items: Item[], axes: readonly string[], cells: readonly Cell[]) {
  return axes.flatMap((axis) => {
    const groups = new Map<string, { axis: string; value: Cell["row"][string]; failed: number; total: number }>()
    for (const item of items) {
      const value = cells[item.index]?.row[axis]
      if (value === undefined) continue
      const key = canonical(value)
      const group = groups.get(key) ?? { axis, value, failed: 0, total: 0 }
      group.total++
      if (!item.ok) group.failed++
      groups.set(key, group)
    }
    return [...groups.values()].filter((group) => group.failed)
  })
}

export function aggregate(
  command: string,
  items: Item[],
  error?: Failure,
  setFindings: readonly Finding[] = [],
  patch?: { patched: boolean; rejection?: string },
  matrix?: { axes: readonly string[]; cells: readonly Cell[] },
) {
  const failed = items.filter((item) => !item.ok).length
  const setFailed = setFindings.filter((item) => item.status === "fail").length
  const setIncomplete = setFindings.filter((item) => item.status === "needs-dom").length
  if (!error && setFailed) error = new Failure("policy-failure", "A whole-set Check failed.", 4)
  if (!error && setIncomplete) error = new Failure("needs-dom", "A whole-set Check needs more measurements.", 3)
  const exitCode =
    [130, 2, 6, 5, 4, 3].find((code) => error?.exitCode === code || items.some((item) => item.exitCode === code)) ?? 0
  const result = response(command, {}, error)
  if (patch?.rejection) result.diagnostics.push({ code: "repair-rejected", detail: patch.rejection })
  return {
    ...result,
    ...(patch && { patched: patch.patched }),
    ok: exitCode === 0,
    exitCode,
    items,
    ...(command === "verify" && { setFindings }),
    summary: {
      succeeded: items.length - failed,
      failed,
      exitCode,
      ...(command === "verify" && { setFailed, setIncomplete }),
      ...(matrix && failed > 0 && { byAxis: clusters(items, matrix.axes, matrix.cells) }),
    },
  }
}

export function reportBatch(batch: ReturnType<typeof aggregate>, jsonl: boolean): void {
  const { command, items, summary, diagnostics, exitCode } = batch
  if (jsonl) {
    if (!items.length && diagnostics.length) {
      console.log(JSON.stringify({ type: "error", command, exitCode, diagnostics }))
      console.log(JSON.stringify({ type: "summary", ...summary }))
    } else {
      for (const item of items) console.log(JSON.stringify({ type: item.ok ? "result" : "error", command, ...item }))
      if (batch.setFindings?.length)
        console.log(
          JSON.stringify({
            type: "set",
            command,
            exitCode: summary.setFailed ? 4 : summary.setIncomplete ? 3 : 0,
            setFindings: batch.setFindings,
          }),
        )
      console.log(JSON.stringify({ type: "summary", ...summary, diagnostics, patched: batch.patched }))
    }
  } else {
    console.log(JSON.stringify(batch))
    for (const item of items)
      for (const entry of item.diagnostics)
        diagnostic(entry.code, ("variantId" in item ? item.variantId : item.a + " -> " + item.b) + " " + entry.detail)
    for (const entry of diagnostics) diagnostic(entry.code, entry.detail)
  }
  process.exitCode = exitCode
}
