import { realpathSync } from "node:fs";
import { dirname, relative, sep } from "node:path";
import { canvasOf, isDrawing, renderSVG, hash, hashes } from "moyo";
import { Failure, detail } from "../error.js";
import { load, type Sources } from "../loader/resolve.js";
import { install } from "../output.js";
import type { Options } from "../parse.js";

function local(base: string, path: string): string {
  return relative(base, path).split(sep).join("/");
}

export async function render(
  { input, output, overwrite, precision }: Options,
  moyoVersion: string,
): Promise<{ svg: string; payload: object }> {
  const files: Sources = new Map();
  const drawing = await load(input, files);
  if (!isDrawing(drawing)) throw new Failure("invalid-input", "Expected a static SVG Drawing as the default export.");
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
      inputsSha256: await hash([null, {}, null, {}, precision]),
      ...(await hashes(tree, canvasOf(tree.original))),
      moyoVersion,
    };
    const { svg } = tree;
    if (output) install(output, svg, overwrite, files);
    return {
      svg,
      payload: { complete: true, provenance, ...(output ? { output, bytes: Buffer.byteLength(svg) } : { svg }) },
    };
  } catch (error) {
    if (error instanceof Failure) throw error;
    throw new Failure("validation-error", detail(error));
  }
}
