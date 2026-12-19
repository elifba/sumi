import { extname } from "node:path";
import { parseArgs } from "node:util";
import { Failure, detail } from "./error.js";

export type Options = {
  input: string;
  output: string | undefined;
  precision: number;
  overwrite: boolean;
  params: Readonly<Record<string, number>>;
  profile: string | undefined;
  query: string | undefined;
  target?: string;
  keep?: "ids";
};

function invalid(message: string): never {
  throw new Failure("invalid-flag", message);
}

export function parse(command: string, args: string[]): Options {
  if (!["run", "render", "inspect", "derender"].includes(command))
    invalid("Expected run, render, inspect or derender.");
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
        set: { type: "string", multiple: true },
        profile: { type: "string" },
        target: { type: "string" },
        keep: { type: "string" },
      },
    });
    const seen = new Set<string>();
    for (const token of tokens)
      if (token.kind === "option") {
        if (token.name !== "set" && seen.has(token.name)) invalid(`Duplicate --${token.name}.`);
        seen.add(token.name);
      }
    const [input, query] = positionals;
    if (!input || positionals.length > (command === "inspect" ? 2 : 1)) invalid("Expected one input.");
    if (command === "derender") {
      if (["set", "profile", "precision", "format"].some((name) => seen.has(name)))
        invalid("Unsupported derender flag.");
      if (values.keep !== undefined && values.keep !== "ids") invalid("Use --keep ids.");
      if (input !== "-" && !/\.svg$/i.test(input))
        throw new Failure("invalid-input", "Expected an SVG file or standard input.");
    } else if (values.target !== undefined || values.keep !== undefined)
      invalid("Use --target and --keep with derender.");
    if (command === "inspect" && (values.format !== undefined || values.precision !== undefined))
      invalid("Unsupported inspect flag.");
    const params = new Map<string, number>();
    for (const entry of values.set ?? []) {
      const match = /^([^=]+)=(-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)$/.exec(entry);
      if (!match?.[1] || !Number.isFinite(Number(match[2]))) invalid("Expected --set name=number.");
      if (params.has(match[1])) invalid(`Duplicate Param ${match[1]}.`);
      params.set(match[1], Number(match[2]));
    }
    if (values.save && (command !== "run" || values.output !== undefined))
      invalid("Use --save only with run and without --output.");
    if (values.jsonl && command === "run") invalid("Use --jsonl with a machine command.");
    if (values.output === "" || values.output === "-") invalid("Specify an output path.");
    const suffix = extname(input);
    let output = values.output;
    if (values.overwrite && !values.save && !output) invalid("Set an output before --overwrite.");
    const extension = output ? extname(output).slice(1).toLowerCase() : "";
    const inferred =
      (command === "render" || command === "run") && ["svg", "png", "pdf"].includes(extension) ? extension : undefined;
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
      params: Object.fromEntries(params),
      profile: values.profile,
      ...(values.target !== undefined && { target: values.target }),
      ...(values.keep === "ids" && { keep: values.keep }),
      query,
      output,
      precision: Number(precision),
      overwrite: values.overwrite ?? false,
    };
  } catch (error) {
    if (error instanceof Failure) throw error;
    invalid(detail(error));
  }
}
