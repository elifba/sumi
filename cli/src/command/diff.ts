import { existsSync } from "node:fs";
import { inspectScene, type PreRender, type Provenance } from "moyo";
import { diff, MissingBaseline, type Side, type SemanticDiff } from "moyo/audit";
import { decodeScene } from "moyo/wire";
import { decodeBaseline } from "../baseline.js";
import { Failure, detail } from "../error.js";
import type { Sources } from "../loader/resolve.js";
import { install, response } from "../output.js";
import type { Options } from "../parse.js";
import { readJSON, variant } from "../variant.js";
import { prepare, type Selected } from "./render.js";

function side({ tree, provenance }: { tree: PreRender; provenance: Provenance | null }): Side {
  return { snapshot: inspectScene(tree).snapshot(provenance ?? {}), provenance };
}

export async function reference(
  options: Options,
  version: string,
  files: Sources,
  current: Provenance | null,
): Promise<Side> {
  const input = options.baseline;
  if (!input || !existsSync(input)) throw new Failure("missing-baseline", "Cannot find the reference document.");
  const { variantId: _id, ...rest } = options;
  const base = { ...rest, input, profile: undefined, params: {}, output: undefined };
  let saved;
  if (/\.json$/i.test(input)) {
    const data = readJSON(input, files);
    try {
      if (data && typeof data === "object" && "schemaVersion" in data) {
        if (data.schemaVersion === "moyo.baseline/1") return decodeBaseline(data);
        if (data.schemaVersion === "moyo.scene/1") return { snapshot: decodeScene(data), provenance: null };
      }
      saved = variant(data);
    } catch (error) {
      if (error instanceof Failure) throw error;
      throw new Failure("invalid-input", detail(error));
    }
  }
  const source = /\.svg$/i.test(input)
    ? await (await import("./derender.js")).reopen(base)
    : await prepare(base, version, undefined, {
        ...(current && "matrix" in current && { cellId: current.variantId }),
        ...(saved && { saved }),
      });
  for (const [path, digest] of source.files) files.set(path, digest);
  return side(source);
}

function compare(a: Side, b: Side, mode: SemanticDiff["mode"], locks: readonly string[]) {
  try {
    const result = diff(a, b, { mode, locks });
    const failure =
      result.verdict === "lock-violation"
        ? new Failure("lock-violation", "A protected target changed.", 5)
        : result.verdict === "incomplete"
          ? new Failure("incomplete-diff", "Some occurrences could not be compared.", 3)
          : undefined;
    return { payload: { diff: result }, failure };
  } catch (error) {
    throw new Failure(error instanceof MissingBaseline ? "missing-baseline" : "invalid-input", detail(error));
  }
}

export async function run(options: Options, version: string) {
  const files: Sources = new Map();
  async function read(input: string) {
    const request = { ...options, input, output: undefined };
    const source = /\.svg$/i.test(input)
      ? await (await import("./derender.js")).reopen(request)
      : await prepare(request, version);
    for (const [path, digest] of source.files) files.set(path, digest);
    return side(source);
  }
  const b = await read(options.second ?? options.input);
  const a = options.second ? await read(options.input) : await reference(options, version, files, b.provenance);
  const left = a.provenance,
    right = b.provenance;
  const mode = options.baseline
    ? "baseline"
    : !left || !right
      ? "inkscape"
      : "matrix" in left && "matrix" in right && left.matrix === right.matrix
        ? "variant"
        : "baseline";
  const result = compare(a, b, mode, options.locks);
  if (options.output)
    install(
      options.output,
      JSON.stringify(response("diff", result.payload, result.failure)) + "\n",
      options.overwrite,
      files,
    );
  return result;
}

export function sequence(options: Options, version: string) {
  let previous: Promise<Side> | undefined;
  async function read(selected: Selected) {
    return side(await prepare(options, version, selected));
  }
  return async (a: Selected, b: Selected) => {
    const first = previous ?? read(a);
    previous = read(b);
    const [left, right] = await Promise.all([first, previous]);
    return compare(left, right, "sequence", options.locks);
  };
}
