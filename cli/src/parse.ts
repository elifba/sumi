import { extname } from "node:path";
import { parseArgs } from "node:util";
import { Failure, detail } from "./error.js";

export type Options = {
  input: string;
  output: string | undefined;
  precision: number;
  overwrite: boolean;
};

function invalid(message: string): never {
  throw new Failure("invalid-flag", message);
}

export function parse(command: string, args: string[]): Options {
  if (command !== "run" && command !== "render") invalid("Expected run or render.");
  try {
    const { values, positionals, tokens } = parseArgs({
      args,
      allowPositionals: true,
      tokens: true,
      options: {
        overwrite: { type: "boolean" },
        output: { type: "string" },
        save: { type: "boolean" },
        jsonl: { type: "boolean" },
        format: { type: "string" },
        precision: { type: "string" },
      },
    });
    const seen = new Set<string>();
    for (const token of tokens)
      if (token.kind === "option") {
        if (seen.has(token.name)) invalid(`Duplicate --${token.name}.`);
        seen.add(token.name);
      }
    const [input] = positionals;
    if (!input || positionals.length !== 1) invalid("Expected one input.");
    if (values.save && (command !== "run" || values.output !== undefined))
      invalid("Use --save only with run and without --output.");
    if (values.jsonl && command !== "render") invalid("Use --jsonl only with render.");
    if (values.output === "" || values.output === "-") invalid("Specify an output path.");
    const suffix = extname(input);
    let output = values.output;
    if (values.overwrite && !values.save && !output) invalid("Set an output before --overwrite.");
    const extension = output ? extname(output).slice(1).toLowerCase() : "";
    const inferred = ["svg", "png", "pdf"].includes(extension) ? extension : undefined;
    const format = values.format ?? inferred ?? "svg";
    if (!["svg", "png", "pdf"].includes(format) || (inferred && format !== inferred))
      invalid("Invalid or conflicting format.");
    if (values.save) output = input.slice(0, input.length - suffix.length) + "." + format;
    const precision = values.precision ?? "4";
    if (!/^\d+$/.test(precision) || Number(precision) > 100) invalid("Precision must be an integer from 0 to 100.");
    if (format !== "svg") {
      if (!output) invalid("Specify an output for PNG or PDF.");
      throw new Failure("backend-unavailable", `No ${format} encoder is available.`, 6);
    }
    return {
      input,
      output,
      precision: Number(precision),
      overwrite: values.overwrite ?? false,
    };
  } catch (error) {
    if (error instanceof Failure) throw error;
    invalid(detail(error));
  }
}
