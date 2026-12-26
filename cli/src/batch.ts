import { statSync } from "node:fs"
import { join } from "node:path"
import { setImmediate } from "node:timers/promises"
import { isMatrix } from "@elifba/sumi"
import { inspect } from "./command/inspect/index.js"
import { render } from "./command/render.js"
import { select, type Selected } from "./prepare.js"
import { detail, Failure } from "./error.js"
import { load, type Sources } from "./loader/index.js"
import { aggregate, install, preflight, response, type Item } from "./output.js"
import type { Options } from "./parse.js"

function destinations(dir: string, selections: Selected[], { overwrite, format }: Options, files: Sources): string[] {
  try {
    if (!statSync(dir).isDirectory()) throw new Failure("output-error", "Expected an output directory.", 6)
    const names = new Set<string>()
    const paths = selections.map(({ cell: { variantId } }) => {
      const encoded = variantId.replace(/[^A-Za-z0-9._%-]/gu, (char) =>
        Array.from(Buffer.from(char), (byte) => "%" + byte.toString(16).padStart(2, "0")).join(""),
      )
      const key = encoded.toLowerCase()
      if (encoded.endsWith(".") || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/.test(key) || names.has(key))
        throw new Failure("output-collision", "Invalid or conflicting output name for " + variantId + ".", 6)
      names.add(key)
      const file = encoded + "." + format
      // Node and Bun do not expose pathconf. Use the portable fallback from the CLI contract.
      if (file.length > 255)
        throw new Failure("output-error", `${variantId} needs ${file.length} bytes. The limit is 255.`, 6)
      return join(dir, file)
    })
    for (const path of paths) preflight(path, overwrite, files)
    return paths
  } catch (error) {
    if (error instanceof Failure) throw error
    throw new Failure("output-error", detail(error), 6)
  }
}

export async function execute(command: "render" | "inspect" | "verify" | "diff", options: Options, version: string) {
  const { input, output, overwrite } = options
  const files: Sources = new Map()
  const definition = await load(input, files)
  if (!isMatrix(definition)) throw new Failure("invalid-input", "Expected a Matrix.")
  const controller = new AbortController()
  let selections: Selected[]
  let expansion
  try {
    expansion = definition.expand()
    selections = expansion.cells.map((cell) => ({
      cell,
      files,
      selection: select(cell, options),
      signal: controller.signal,
    }))
  } catch (error) {
    throw new Failure("invalid-input", detail(error))
  }
  const paths = output && command === "render" ? destinations(output, selections, options, files) : []
  const audit =
    command === "verify"
      ? await (await import("./command/verify.js")).verification(options, version, selections)
      : undefined
  const matrix = audit ? { axes: Object.keys(expansion.axes), cells: expansion.cells } : undefined
  const sources = audit ? new Map([...files, ...audit.files]) : files
  const pair = command === "diff" ? (await import("./command/diff.js")).sequence(options, version) : undefined
  if (output && command !== "render") preflight(output, overwrite, sources)

  const items: Item[] = []
  let cancelled: Failure | undefined
  function cancel() {
    cancelled = new Failure("cancelled", "Cancelled.", 130)
    controller.abort(cancelled)
  }
  process.on("SIGINT", cancel)
  process.on("SIGTERM", cancel)
  try {
    for (const [index, selected] of selections.entries()) {
      const next = pair && selections[index + 1]
      if (pair && !next) break
      await setImmediate()
      if (cancelled) break
      let payload: object = {}
      let failure: Failure | undefined
      try {
        if (pair && next) ({ payload, failure } = await pair(selected, next))
        else if (audit) ({ payload, failure } = await audit.run(selected))
        else if (command === "inspect") payload = await inspect(options, version, selected)
        else ({ payload, failure } = await render({ ...options, output: paths[index] }, version, selected))
      } catch (error) {
        failure = error instanceof Failure ? error : new Failure("invalid-input", detail(error))
      }
      const { command: _command, ...result } = response(command, payload, failure)
      const identity = next
        ? { a: selected.cell.variantId, b: next.cell.variantId }
        : { variantId: selected.cell.variantId }
      items.push({ index, ...identity, ...result })
    }
    let batch
    try {
      const fixed =
        options.fix && audit && !cancelled && items.every((item) => ![2, 6, 130].includes(item.exitCode))
          ? await audit.fix(definition.kind === "assembly")
          : undefined
      if (fixed && !cancelled) {
        for (const [index, { payload, failure }] of fixed.results.entries()) {
          const selected = selections[index]
          if (!selected) throw new Failure("invalid-input", "Missing Matrix cell.")
          const { command: _command, ...result } = response(command, payload, failure)
          items[index] = { index, variantId: selected.cell.variantId, ...result }
        }
      }
      batch = aggregate(
        command,
        items,
        cancelled ?? audit?.removed,
        cancelled ? [] : (fixed?.setFindings ?? audit?.finish()),
        options.fix
          ? { patched: !cancelled && !!fixed?.patched, ...(fixed?.rejection && { rejection: fixed.rejection }) }
          : undefined,
        matrix,
      )
    } catch (error) {
      if (error instanceof Failure) return aggregate(command, items, error, [], undefined, matrix)
      throw error
    }
    if (output && ((batch.ok && command === "inspect") || ((audit || pair) && [0, 3, 4, 5].includes(batch.exitCode)))) {
      try {
        install(output, JSON.stringify(batch) + "\n", overwrite, sources)
      } catch (error) {
        if (!(error instanceof Failure)) throw error
        batch.ok = false
        batch.exitCode = batch.summary.exitCode = error.exitCode
        batch.diagnostics.push({ code: error.code, detail: error.message })
      }
    }
    return batch
  } finally {
    process.off("SIGINT", cancel)
    process.off("SIGTERM", cancel)
  }
}
