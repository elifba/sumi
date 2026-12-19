import { inspectScene, isMatrix, type Provenance, type Scene, type Variant } from "moyo";
import { checkLocks, MissingBaseline, type Side } from "moyo/audit";
import { detail, Failure } from "../error.js";
import { load, type Sources } from "../loader/resolve.js";
import type { Options } from "../parse.js";
import { baseline, reference } from "./diff.js";
import { prepare, select, type Selected } from "./render.js";

type Guard = { baseline: Side; targets: readonly string[] };

function check({ baseline: previous, targets }: Guard, current: Side) {
  try {
    return checkLocks(previous, current, targets);
  } catch (error) {
    throw new Failure(error instanceof MissingBaseline ? "missing-baseline" : "invalid-input", detail(error));
  }
}

export async function guards(
  options: Options,
  version: string,
  files: Sources,
  current: { provenance: Provenance | null; saved?: Variant } | undefined,
  batch?: readonly Selected[],
) {
  const byId = new Map<string, Guard>();
  const removed: string[] = [];
  if (options.baseline && current) {
    byId.set("", { baseline: await reference(options, version, files, current), targets: options.locks });
  } else if (options.baseline && batch) {
    await baseline(options, files, undefined, async (input, protectedFiles, root) => {
      if (/\.(svg|json)$/i.test(input)) throw new Failure("invalid-input", "Expected a Matrix source as the baseline.");
      const sources: Sources = new Map();
      const matrix = await load(input, sources, root);
      if (!isMatrix(matrix)) throw new Failure("invalid-input", "Expected a Matrix source as the baseline.");
      for (const [path, digest] of sources) protectedFiles.set(path, digest);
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
          const guard = { baseline: { snapshot: inspectScene(tree).snapshot(provenance), provenance }, targets };
          if (selected.has(id)) byId.set(id, guard);
          else {
            check(guard, guard.baseline);
            removed.push(id);
          }
        }
      } catch (error) {
        if (error instanceof Failure) throw error;
        throw new Failure("invalid-input", detail(error));
      }
    });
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
