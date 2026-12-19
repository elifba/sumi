import { realpathSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import {
  canvasOf,
  isDrawing,
  isMatrix,
  isParametric,
  parameters,
  renderSVG,
  withOverrides,
  hash,
  hashes,
  type PreRender,
  type Cell,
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
  const path = saved ? resolve(dirname(input), "matrix" in saved ? saved.matrix : saved.drawing) : input;
  const files: Sources = new Map();
  const definition = await load(path, files);
  const entry = realpathSync(path);
  const id = saved && "matrix" in saved ? saved.variantId : options.variantId;
  let cell: Cell | undefined;
  try {
    if (isMatrix(definition)) {
      if (!id) throw new TypeError("Select a Matrix cell with --variant ID.");
      cell = definition.expand().cells.find((candidate) => candidate.variantId === id);
      if (!cell) throw new TypeError("Unknown Matrix cell " + id + ".");
    } else if (id !== undefined) throw new TypeError("Expected a Matrix.");
  } catch (error) {
    throw new Failure(saved ? "replay-mismatch" : "invalid-input", detail(error));
  }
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
    let profile = edits?.profile ?? saved?.profile ?? null;
    let style = saved?.style ?? {};
    const overrides = edits?.params ?? {};
    let drawing: unknown = definition;
    let params: Readonly<Record<string, Param["default"]>> = {};
    try {
      const schema = cell?.schema ?? (isParametric(definition) ? definition.params : {});
      const entries = Object.entries(overrides).map(([key, text]) => [key, parseValue(schema[key], text)]);
      const changes = Object.fromEntries(entries);
      if (cell) {
        const previous = saved && { params: saved.params, profile: saved.profile, style: saved.style };
        const selection = cell.resolve(
          { params: changes, ...(edits?.profile !== undefined && { profile: edits.profile }) },
          previous,
        );
        ({ params, profile, style } = selection);
        drawing = cell.render(selection);
      } else {
        if (isParametric(definition)) {
          if (saved && Object.keys(saved.params).length !== Object.keys(definition.params).length)
            throw new TypeError("Expected all saved Params.");
          params = parameters(definition.params, { ...saved?.params, ...changes });
          drawing = definition.render(params, profile ?? undefined);
        } else if (profile !== null || entries.length || Object.keys(saved?.params ?? {}).length)
          throw new TypeError("This Drawing has no Params or Profiles.");
        if (isDrawing(drawing)) drawing = withOverrides(drawing, style);
      }
    } catch (error) {
      throw new Failure("invalid-input", detail(error));
    }
    if (!isDrawing(drawing)) throw new Failure("invalid-input", "Expected an SVG Drawing.");
    try {
      const tree = renderSVG(drawing, { precision });
      const paths = Array.from(files, ([file, digest]) => [local(dirname(entry), file), digest] as const);
      paths.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      const provenance = {
        ...(cell
          ? { matrix: local(base, entry), variantId: cell.variantId, renderOrderIndex: cell.renderOrderIndex }
          : { drawing: local(base, entry) }),
        sourceSha256: await hash(paths),
        inputsSha256: await hash([cell?.variantId ?? null, params, profile, style, precision]),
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
