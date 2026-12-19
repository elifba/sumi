import { realpathSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import {
  canvasOf,
  isDrawing,
  isParametric,
  parameters,
  renderSVG,
  withStyles,
  hash,
  hashes,
  type PreRender,
  type Param,
  type Provenance,
} from "moyo";
import { Failure, detail } from "../error.js";
import { load, type Sources } from "../loader/resolve.js";
import { install } from "../output.js";
import { compareReplay, readVariant } from "../variant.js";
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
  options: Options,
  moyoVersion: string,
): Promise<{ tree: PreRender & { svg: string }; provenance: Provenance; files: Sources }> {
  const { input, output } = options;
  const records: Sources = new Map();
  const saved = /\.json$/i.test(input) ? readVariant(input, records) : undefined;
  const path = saved ? resolve(dirname(input), saved.drawing) : input;
  const files: Sources = new Map();
  const definition = await load(path, files);
  const entry = realpathSync(path);
  const style = saved?.style ?? {};
  const selectors = Object.entries(style).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const appearance = selectors.length ? Object.fromEntries(selectors) : undefined;
  let base = process.cwd();
  if (output) {
    try {
      base = realpathSync(dirname(output));
    } catch (error) {
      throw new Failure("output-error", detail(error), 6);
    }
  }

  async function build(edits?: Options) {
    const precision = edits?.precision ?? saved?.precision ?? 4;
    const profile = edits?.profile ?? saved?.profile ?? undefined;
    const overrides = edits?.params ?? {};
    let drawing: unknown = definition;
    let params: Readonly<Record<string, Param["default"]>> = {};
    if (isParametric(definition)) {
      try {
        if (saved && Object.keys(saved.params).length !== Object.keys(definition.params).length)
          throw new TypeError("Expected all saved Params.");
        const entries = Object.entries(overrides).map(([key, text]) => [key, parseValue(definition.params[key], text)]);
        params = parameters(definition.params, { ...saved?.params, ...Object.fromEntries(entries) });
        drawing = definition.render(params, profile);
      } catch (error) {
        throw new Failure("invalid-input", detail(error));
      }
    } else if (profile !== undefined || Object.keys(overrides).length || Object.keys(saved?.params ?? {}).length)
      throw new Failure("invalid-input", "This Drawing has no Params or Profiles.");
    if (!isDrawing(drawing)) throw new Failure("invalid-input", "Expected an SVG Drawing.");
    try {
      const tree = renderSVG(withStyles(drawing, undefined, appearance), { precision });
      const paths = Array.from(files, ([file, digest]) => [local(dirname(entry), file), digest] as const);
      paths.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      const provenance = {
        drawing: local(base, entry),
        sourceSha256: await hash(paths),
        inputsSha256: await hash([null, params, profile ?? null, style, precision]),
        ...(await hashes(tree, canvasOf(tree.original))),
        moyoVersion,
      };
      return { tree, provenance, files: new Map([...files, ...records]) };
    } catch (error) {
      throw new Failure("validation-error", detail(error));
    }
  }

  if (saved) {
    const original = await build().catch((error: unknown) => {
      throw new Failure("replay-mismatch", detail(error));
    });
    compareReplay(saved.provenance, original.provenance);
    if (
      options.profile === undefined &&
      !Object.keys(options.params).length &&
      (options.precision === undefined || options.precision === saved.precision)
    )
      return original;
  }
  return build(options);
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
