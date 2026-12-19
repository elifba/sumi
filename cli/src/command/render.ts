import { realpathSync } from "node:fs";
import { dirname, relative, sep } from "node:path";
import {
  canvasOf,
  isDrawing,
  isParametric,
  parameters,
  renderSVG,
  hash,
  hashes,
  type PreRender,
  type Param,
} from "moyo";
import { Failure, detail } from "../error.js";
import { load, type Sources } from "../loader/resolve.js";
import { install } from "../output.js";
import type { Provenance } from "../baseline.js";
import type { Options } from "../parse.js";

function local(base: string, path: string): string {
  return relative(base, path).split(sep).join("/");
}

function parseValue(field: Param | undefined, text: string): unknown {
  switch (field?.kind) {
    case "enum":
      return text;
    case "paper":
      return text.trimStart().startsWith("{") ? JSON.parse(text) : text;
    case "bool":
      return text === "true" || text === "false" ? text === "true" : text;
    default:
      return /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) ? Number(text) : text;
  }
}

export async function prepare(
  { input, output, precision, params: overrides, profile }: Options,
  moyoVersion: string,
): Promise<{ tree: PreRender & { svg: string }; provenance: Provenance; files: Sources }> {
  const files: Sources = new Map();
  const definition = await load(input, files);
  let drawing: unknown = definition;
  let params: Readonly<Record<string, Param["default"]>> = {};
  if (isParametric(definition)) {
    try {
      const entries = Object.entries(overrides).map(([key, text]) => [key, parseValue(definition.params[key], text)]);
      params = parameters(definition.params, Object.fromEntries(entries));
      drawing = definition.render(params, profile);
    } catch (error) {
      throw new Failure("invalid-input", detail(error));
    }
  } else if (profile !== undefined || Object.keys(overrides).length)
    throw new Failure("invalid-input", "This Drawing has no Params or Profiles.");
  if (!isDrawing(drawing)) throw new Failure("invalid-input", "Expected an SVG Drawing.");
  const entry = realpathSync(input);
  let base = process.cwd();
  if (output) {
    try {
      base = realpathSync(dirname(output));
    } catch (error) {
      throw new Failure("output-error", detail(error), 6);
    }
  }
  try {
    const tree = renderSVG(drawing, { precision });
    const paths = Array.from(files, ([file, digest]) => [local(dirname(entry), file), digest] as const);
    paths.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const provenance = {
      drawing: local(base, entry),
      sourceSha256: await hash(paths),
      inputsSha256: await hash([null, params, profile ?? null, {}, precision]),
      ...(await hashes(tree, canvasOf(tree.original))),
      moyoVersion,
    };
    return { tree, provenance, files };
  } catch (error) {
    if (error instanceof Failure) throw error;
    throw new Failure("validation-error", detail(error));
  }
}

export async function render(options: Options, moyoVersion: string): Promise<{ svg: string; payload: object }> {
  const {
    tree: { svg },
    provenance,
    files,
  } = await prepare(options, moyoVersion);
  const { output, overwrite } = options;
  if (output) install(output, svg, overwrite, files);
  return {
    svg,
    payload: { complete: true, provenance, ...(output ? { output, bytes: Buffer.byteLength(svg) } : { svg }) },
  };
}
