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
  type Variant,
} from "moyo";
import { Failure, detail } from "../error.js";
import { load, type Sources } from "../loader/resolve.js";
import { install } from "../output.js";
import { compareReplay, readJSON, variant } from "../variant.js";
import type { Options } from "../parse.js";

function local(base: string, path: string): string {
  return relative(base, path).split(sep).join("/");
}

function parseValue(field: Param | undefined, text: string): Param["default"] {
  switch (field?.kind) {
    case "enum":
      return text;
    case "paper":
      return text.trimStart().startsWith("{") ? parameters({ paper: field }, { paper: JSON.parse(text) }).paper : text;
    case "bool":
      return text === "true" || text === "false" ? text === "true" : text;
    default:
      return /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) ? Number(text) : text;
  }
}

type Selection = ReturnType<Cell["resolve"]>;
export type Selected = { cell: Cell; files: Sources; signal: AbortSignal; selection: Selection };

function changes(schema: Cell["schema"], overrides: Options["params"]) {
  return Object.fromEntries(
    Object.entries(overrides).map(([key, text]) => [key, parseValue(schema[key], text)] as const),
  );
}

export function select(cell: Cell, edits?: Options, saved?: Selection): Selection {
  const params = changes(cell.schema, edits?.params ?? {});
  return cell.resolve({ params, ...(edits?.profile !== undefined && { profile: edits.profile }) }, saved);
}

export async function prepare(
  options: Options,
  moyoVersion: string,
  selected?: Selected,
  reference?: { cellId?: string; saved?: Variant; root?: string },
): Promise<{
  tree: PreRender & { svg: string };
  provenance: Provenance;
  files: Sources;
  selection: Selection;
  checks: Cell["checks"];
  policy: Cell["policy"];
  saved?: Variant;
}> {
  const { input, output } = options;
  const records: Sources = new Map();
  const saved = reference?.saved ?? (/\.json$/i.test(input) ? variant(readJSON(input, records)) : undefined);
  const path =
    saved && !reference?.root ? resolve(dirname(input), "matrix" in saved ? saved.matrix : saved.drawing) : input;
  const files: Sources = selected?.files ?? new Map();
  const definition = selected ? undefined : await load(path, files, reference?.root);
  const entry = realpathSync(path);
  const id =
    saved && "matrix" in saved
      ? saved.variantId
      : (options.variantId ?? (isMatrix(definition) && !saved ? reference?.cellId : undefined));
  let cell = selected?.cell;
  try {
    if (isMatrix(definition)) {
      if (!id) throw new TypeError("Select a Matrix cell with --variant ID.");
      cell = definition.expand().cells.find((candidate) => candidate.variantId === id);
      if (!cell && reference?.cellId && (!saved || reference.root))
        throw new Failure("missing-baseline", "Missing reference cell " + id + ".");
      if (!cell) throw new TypeError("Unknown Matrix cell " + id + ".");
    } else if (id !== undefined) throw new TypeError("Expected a Matrix.");
  } catch (error) {
    if (error instanceof Failure) throw error;
    throw new Failure(saved && !reference?.root ? "replay-mismatch" : "invalid-input", detail(error));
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
      if (cell) {
        const previous = saved && { params: saved.params, profile: saved.profile, style: saved.style };
        const selection = selected?.selection ?? select(cell, edits, previous);
        ({ params, profile, style } = selection);
        drawing = cell.render(selection);
      } else {
        if (isParametric(definition)) {
          if (saved && Object.keys(saved.params).length !== Object.keys(definition.params).length)
            throw new TypeError("Expected all saved Params.");
          params = parameters(definition.params, { ...saved?.params, ...changes(definition.params, overrides) });
          drawing = definition.render(params, profile ?? undefined);
        } else if (profile !== null || Object.keys(overrides).length || Object.keys(saved?.params ?? {}).length)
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
      return {
        tree,
        provenance,
        ...(saved && { saved }),
        files: saved ? new Map([...files, ...records]) : files,
        selection: { params, profile, style },
        policy: cell?.policy,
        checks: cell?.checks ?? (isParametric(definition) ? definition.checks : []),
      };
    } catch (error) {
      throw new Failure("validation-error", detail(error));
    }
  }

  if (saved && !reference?.root) {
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
  const result = await build(options);
  selected?.signal.throwIfAborted();
  return result;
}

export async function render(
  options: Options,
  moyoVersion: string,
  selected?: Selected,
): Promise<{ svg: string; payload: object }> {
  const {
    tree: { svg },
    provenance,
    files,
  } = await prepare(options, moyoVersion, selected);
  const { output, overwrite } = options;
  if (output) install(output, svg, overwrite, files);
  return {
    svg,
    payload: { complete: true, provenance, ...(output ? { output, bytes: Buffer.byteLength(svg) } : { svg }) },
  };
}
