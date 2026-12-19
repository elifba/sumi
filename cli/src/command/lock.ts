import { existsSync } from "node:fs";
import { inspectScene, isMatrix, type Provenance, type Scene } from "moyo";
import { checkLocks, MissingBaseline, type Side } from "moyo/audit";
import { detail, Failure } from "../error.js";
import { load, type Sources } from "../loader/resolve.js";
import type { Options } from "../parse.js";
import { reference } from "./diff.js";
import { prepare, select, type Selected } from "./render.js";

type Guard = { baseline: Side; targets: readonly string[] };

function check({ baseline, targets }: Guard, current: Side) {
  try {
    return checkLocks(baseline, current, targets);
  } catch (error) {
    throw new Failure(error instanceof MissingBaseline ? "missing-baseline" : "invalid-input", detail(error));
  }
}

export async function guards(
  options: Options,
  version: string,
  files: Sources,
  current: Provenance | null,
  batch?: readonly Selected[],
) {
  const input = options.baseline;
  const byId = new Map<string, Guard>();
  const removed: string[] = [];
  if (input && !batch) {
    const baseline = await reference(options, version, files, current);
    byId.set("", { baseline, targets: options.locks });
  } else if (input && batch) {
    if (!existsSync(input)) throw new Failure("missing-baseline", "Cannot find the reference Matrix.");
    if (/\.(svg|json)$/i.test(input)) throw new Failure("invalid-input", "Expected a Matrix source as the baseline.");
    const sources: Sources = new Map();
    const matrix = await load(input, sources);
    if (!isMatrix(matrix)) throw new Failure("invalid-input", "Expected a Matrix source as the baseline.");
    for (const [path, digest] of sources) files.set(path, digest);
    const selected = new Set(batch.map(({ cell }) => cell.variantId));
    const groups = Map.groupBy(options.locks, (key) => key.split(/[#/]/, 1)[0] ?? "");
    const base = { ...options, input, profile: undefined, params: {}, output: undefined };
    const signal = batch[0]?.signal ?? new AbortController().signal;
    try {
      const cells = new Map(matrix.expand().cells.map((cell) => [cell.variantId, cell]));
      for (const [id, targets] of groups) {
        const cell = cells.get(id);
        if (!cell) throw new Failure("missing-baseline", "Missing reference cell " + id + ".");
        const { tree, provenance } = await prepare(base, version, {
          cell,
          selection: select(cell),
          files: sources,
          signal,
        });
        const baseline = { snapshot: inspectScene(tree).snapshot(provenance), provenance };
        const guard = { baseline, targets };
        if (selected.has(id)) byId.set(id, guard);
        else {
          check(guard, baseline);
          removed.push(id);
        }
      }
    } catch (error) {
      if (error instanceof Failure) throw error;
      throw new Failure("invalid-input", detail(error));
    }
  }
  return {
    removed: removed.length
      ? new Failure("lock-violation", "Missing protected cells " + removed.join(", ") + ".", 5)
      : undefined,
    evaluate(scene: Scene, provenance: Provenance | null, selected?: Selected) {
      const guard = byId.get(selected?.cell.variantId ?? "");
      if (guard) return check(guard, { snapshot: scene.snapshot(provenance ?? {}), provenance });
    },
  };
}
