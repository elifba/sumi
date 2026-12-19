#!/usr/bin/env node
import pkg from "#manifest" with { type: "json" };
import { parse } from "./parse.js";
import { Failure, detail } from "./error.js";
import { report } from "./output.js";

const [command = "", ...args] = process.argv.slice(2);
const end = args.indexOf("--");
const jsonl = command === "render" && args.slice(0, end < 0 ? args.length : end).includes("--jsonl");
try {
  if (command === "--version" && !args.length) {
    console.log(
      JSON.stringify({
        version: pkg.version,
        runtime: process.versions.bun ? "bun" : "node",
        contracts: [],
        dependencies: pkg.dependencies,
      }),
    );
  } else if (
    (command === "--help" && !args.length) ||
    (["run", "render"].includes(command) && args.length === 1 && args[0] === "--help")
  ) {
    if (command !== "run")
      console.log("moyo render INPUT [--precision N] [--format svg] [--output FILE] [--overwrite] [--jsonl]");
    if (command !== "render")
      console.log("moyo run INPUT [--precision N] [--format svg] [--output FILE | --save] [--overwrite]");
  } else {
    const options = parse(command, args);
    const { render } = await import("./command/render.js");
    const { svg, payload } = await render(options, pkg.version);
    if (command === "render") report(jsonl, payload);
    else if (!options.output) process.stdout.write(svg);
  }
} catch (error) {
  const failure = error instanceof Failure ? error : new Failure("module-load-error", detail(error));
  if (command === "render") report(jsonl, {}, failure);
  if (!jsonl)
    console.error(
      failure.code +
        " " +
        failure.message.replace(/[\p{Cc}]/gu, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")),
    );
  process.exitCode = failure.exitCode;
}
