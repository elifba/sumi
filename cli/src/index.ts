#!/usr/bin/env node
import pkg from "#manifest" with { type: "json" }
import { parse } from "./parse.js"
import { Failure, detail } from "./error.js"
import { aggregate, diagnostic, report, reportBatch } from "./output.js"

const [command = "", ...args] = process.argv.slice(2)
const end = args.indexOf("--")
const machine = ["render", "inspect", "verify", "diff", "derender"].includes(command)
const switches = args.slice(0, end < 0 ? args.length : end)
const jsonl = machine && command !== "derender" && switches.includes("--jsonl")
const batch =
  command === "diff"
    ? switches.includes("--sequence")
    : (command === "inspect" || command === "render" || command === "verify") && switches.includes("--matrix")
try {
  if (command === "--version" && !args.length) {
    console.log(
      JSON.stringify({
        version: pkg.version,
        runtime: process.versions.bun ? "bun" : "node",
        contracts: [
          "sumi.scene/1",
          "sumi.baseline/1",
          "sumi.variant/1",
          "sumi.variant/2",
          "sumi.checks/1",
          "sumi.diff/1",
          "sumi.feedback/1",
          "sumi.overlay/1",
          "sumi.attention/1",
        ],
        dependencies: pkg.dependencies,
      }),
    )
  } else if (
    (command === "--help" && !args.length) ||
    ((command === "mcp" || machine) && args.length === 1 && args[0] === "--help")
  ) {
    const flags = "[--set NAME=VALUE] [--style NAME=VALUE] [--profile NAME]"
    if (command === "--help") console.log("svgx INPUT [--save]  (use svgx --help for raw output options)")
    if (command === "--help" || command === "mcp") console.log("sumi mcp")
    const input = "(INPUT [--variant ID | --matrix] | --variant FILE.json)"
    if (command === "--help" || command === "diff")
      console.log(
        "sumi diff (A B | INPUT --baseline REF | MATRIX --sequence) [--lock TARGET]... [--output FILE] [--overwrite] [--jsonl]",
      )
    if (command === "--help" || command === "verify")
      console.log(
        `sumi verify ${input} ${flags} [--precision N] [--policy NAME_OR_FILE] [--checks FILE.json]... [--baseline REF --lock TARGET...] [--fix] [--output FILE] [--overwrite] [--jsonl]`,
      )
    if (command === "--help" || command === "derender")
      console.log("sumi derender INPUT [--target #ID] [--keep ids] [--output FILE] [--overwrite]")
    if (command === "--help" || command === "inspect") {
      console.log(
        `sumi inspect (INPUT [QUERY] [--variant ID | --matrix] | --variant FILE.json) ${flags} [--precision N] [--output FILE] [--overwrite] [--jsonl]`,
      )
      console.log(
        '  Path QUERY accepts JSON for at, nearest, ticks, contact, move, pull or control. Example {"op":"ticks","stableKey":"#arch","stepMm":5,"lengthMm":3}',
      )
    }
    if (command === "--help" || command === "render")
      console.log(
        `sumi render ${input} ${flags} [--proof [--paper NAME] | --crop X,Y,W,H[,ZOOM]] [--precision N] [--format svg|png|pdf] [--output FILE_OR_DIR] [--overwrite] [--jsonl]`,
      )
  } else if (command === "mcp") {
    if (args.length) throw new Failure("invalid-flag", "mcp does not accept arguments.")
    const { serve } = await import("./command/mcp.js")
    await serve(pkg.version)
  } else {
    if (!machine) throw new Failure("invalid-flag", "Use sumi --help for the list of commands.")
    const options = parse(command, args)
    if (
      (options.matrix && (command === "render" || command === "inspect" || command === "verify")) ||
      (command === "diff" && options.sequence)
    ) {
      const { execute } = await import("./batch.js")
      reportBatch(await execute(command, options, pkg.version), jsonl)
    } else if (command === "verify" || command === "diff") {
      const { run } = command === "diff" ? await import("./command/diff.js") : await import("./command/verify.js")
      const result = await run(options, pkg.version)
      const { payload, failure } = result
      const rejection = "rejection" in result && typeof result.rejection === "string" ? result.rejection : undefined
      report(command, jsonl, payload, failure, rejection)
      if (rejection && !jsonl) diagnostic("repair-rejected", rejection)
      if (failure) {
        process.exitCode = failure.exitCode
        if (!jsonl) diagnostic(failure.code, failure.message)
      }
    } else if (command === "derender") {
      const { derender } = await import("./command/derender.js")
      report(command, false, await derender(options))
    } else if (command === "inspect") {
      const { inspect } = await import("./command/inspect.js")
      report(command, jsonl, await inspect(options, pkg.version))
    } else {
      const { render } = await import("./command/render.js")
      const { payload, failure } = await render(options, pkg.version)
      report(command, jsonl, payload, failure)
      if (failure) {
        process.exitCode = failure.exitCode
        if (!jsonl) diagnostic(failure.code, failure.message)
      }
    }
  }
} catch (error) {
  const failure = error instanceof Failure ? error : new Failure("module-load-error", detail(error))
  if (batch) reportBatch(aggregate(command, [], failure), jsonl)
  else {
    if (machine) report(command, jsonl, {}, failure)
    if (!jsonl) diagnostic(failure.code, failure.message)
  }
  process.exitCode = failure.exitCode
}
