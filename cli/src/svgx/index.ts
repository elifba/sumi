#!/usr/bin/env node
import pkg from "#manifest" with { type: "json" }
import { Failure, detail } from "../error.js"
import { diagnostic } from "../output.js"
import { parse } from "../parse.js"

const args = process.argv.slice(2)
try {
  if (args.length === 1 && args[0] === "--help") {
    console.log(
      "svgx (INPUT [--variant ID] | --variant FILE.json) [--set NAME=VALUE] [--style NAME=VALUE] [--profile NAME] [--precision N] [--format svg|png|pdf] [--output FILE | --save] [--overwrite]",
    )
  } else if (args.length === 1 && args[0] === "--version") {
    console.log(pkg.version)
  } else {
    const options = parse("svgx", args)
    const { render } = await import("../command/render.js")
    const { svg, failure } = await render(options, pkg.version)
    if (!options.output) process.stdout.write(svg)
    if (failure) throw failure
  }
} catch (error) {
  const failure = error instanceof Failure ? error : new Failure("module-load-error", detail(error))
  diagnostic(failure.code, failure.message)
  process.exitCode = failure.exitCode
}
