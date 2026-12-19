#!/usr/bin/env node
import pkg from "#manifest" with { type: "json" };
import { parse } from "./parse.js";
import { Failure, detail } from "./error.js";
import { report } from "./output.js";

const [command = "", ...args] = process.argv.slice(2);
const end = args.indexOf("--");
const machine = ["render", "inspect", "derender"].includes(command);
const jsonl = machine && args.slice(0, end < 0 ? args.length : end).includes("--jsonl");
try {
  if (command === "--version" && !args.length) {
    console.log(
      JSON.stringify({
        version: pkg.version,
        runtime: process.versions.bun ? "bun" : "node",
        contracts: ["moyo.scene/1", "moyo.baseline/1", "moyo.variant/1"],
        dependencies: pkg.dependencies,
      }),
    );
  } else if (
    (command === "--help" && !args.length) ||
    ((command === "run" || machine) && args.length === 1 && args[0] === "--help")
  ) {
    const flags = "[--set NAME=VALUE] [--profile NAME]";
    const input = "(INPUT [--variant ID] | --variant FILE.json)";
    if (command === "--help" || command === "derender")
      console.log("moyo derender INPUT [--target #ID] [--keep ids] [--output FILE] [--overwrite] [--jsonl]");
    if (command === "--help" || command === "inspect")
      console.log(
        `moyo inspect (INPUT [QUERY] [--variant ID] | --variant FILE.json) ${flags} [--output FILE] [--overwrite] [--jsonl]`,
      );
    if (command === "--help" || command === "render")
      console.log(
        `moyo render ${input} ${flags} [--precision N] [--format svg] [--output FILE] [--overwrite] [--jsonl]`,
      );
    if (command === "--help" || command === "run")
      console.log(`moyo run ${input} ${flags} [--precision N] [--format svg] [--output FILE | --save] [--overwrite]`);
  } else {
    const options = parse(command, args);
    if (command === "derender") {
      const { derender } = await import("./command/derender.js");
      report(command, jsonl, await derender(options));
    } else if (command === "inspect") {
      const { inspect } = await import("./command/inspect.js");
      report(command, jsonl, await inspect(options, pkg.version));
    } else {
      const { render } = await import("./command/render.js");
      const { svg, payload } = await render(options, pkg.version);
      if (command === "render") report(command, jsonl, payload);
      else if (!options.output) process.stdout.write(svg);
    }
  }
} catch (error) {
  const failure = error instanceof Failure ? error : new Failure("module-load-error", detail(error));
  if (machine) report(command, jsonl, {}, failure);
  if (!jsonl)
    console.error(
      failure.code +
        " " +
        failure.message.replace(/[\p{Cc}]/gu, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")),
    );
  process.exitCode = failure.exitCode;
}
