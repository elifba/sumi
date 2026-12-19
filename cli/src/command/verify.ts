import { inspectScene } from "moyo";
import {
  builtin,
  composePolicies,
  decodeChecks,
  isPolicy,
  verify,
  verifySet,
  type SceneCheck,
  type Policy,
  type CellInspection,
} from "moyo/audit";
import { detail, Failure } from "../error.js";
import { load, source as readSource, type Sources } from "../loader/resolve.js";
import { install, response } from "../output.js";
import type { Options } from "../parse.js";
import { prepare, type Selected } from "./render.js";
import { guards } from "./lock.js";

function invalid(error: unknown): never {
  if (error instanceof Failure) throw error;
  throw new Failure("invalid-input", detail(error));
}

function saved(path: string, files: Sources): readonly SceneCheck[] {
  try {
    return decodeChecks(JSON.parse(readSource(path, files)));
  } catch (error) {
    invalid(error);
  }
}

async function requested(path: string | undefined, files: Sources): Promise<Policy[]> {
  if (path === undefined) return [];
  if (path === "print" || path === "laser" || path === "plotter") return [builtin[path]];
  const policy = await load(path, files);
  if (!isPolicy(policy)) throw new Failure("invalid-input", "Expected a Policy.");
  return [policy];
}

async function singleSource(options: Options, version: string) {
  return /\.svg$/i.test(options.input)
    ? {
        ...(await (await import("./derender.js")).reopen(options)),
        selection: { params: {}, style: {}, profile: null },
        checks: [],
        policy: undefined,
      }
    : await prepare(options, version);
}

export async function run(options: Options, version: string) {
  const audit = await verification(options, version);
  return audit.run();
}

export async function verification(options: Options, version: string, batch?: readonly Selected[]) {
  const files: Sources = new Map();
  const checks = options.checks.flatMap((path) => saved(path, files));
  const single = batch ? undefined : await singleSource(options, version);
  const locks = await guards(options, version, files, single?.provenance ?? null, batch);
  const extra = await requested(options.policy, files);
  const cells: CellInspection[] = [];
  function compose(declared?: Policy) {
    try {
      return composePolicies(...(declared ? [declared] : []), ...extra);
    } catch (error) {
      invalid(error);
    }
  }
  const policy = compose(single?.policy ?? batch?.[0]?.cell.policy);
  if (batch) {
    for (const { cell } of batch) {
      const ids = [...cell.checks, ...checks, ...policy.checks].map((check) => check.id);
      if (new Set(ids).size !== ids.length)
        throw new Failure("invalid-input", "Duplicate Check in " + cell.variantId + ".");
    }
  }

  async function evaluate(selected?: Selected) {
    const source = selected ? await prepare(options, version, selected) : single;
    if (!source) throw new Failure("invalid-input", "Expected a Matrix cell.");
    const { params, style, profile } = source.selection;
    try {
      const scene = inspectScene(source.tree);
      const evidence = locks.evaluate(scene, source.provenance, selected);
      const { uncertifiedChecks, ...report } = verify(
        { params, scene, style },
        { policy, checks: [...source.checks, ...checks] },
      );
      if (selected && uncertifiedChecks)
        cells.push({ variantId: selected.cell.variantId, params, style, profile, scene });
      const incomplete = !selected && uncertifiedChecks;
      const failure = evidence?.lockViolations.length
        ? new Failure("lock-violation", "A protected target changed.", 5)
        : report.findings.some((f) => f.status === "fail")
          ? new Failure("policy-failure", "A Check failed.", 4)
          : incomplete
            ? new Failure("incomplete-verification", "Whole-set Checks require all Matrix cells.", 3)
            : evidence?.incomplete
              ? new Failure("incomplete-verification", "A Lock needs more measurements.", 3)
              : report.findings.some((f) => f.status === "needs-dom")
                ? new Failure("needs-dom", "A Check needs more measurements.", 3)
                : undefined;
      const payload = {
        ...report,
        ...(evidence && { lockViolations: evidence.lockViolations }),
        ...(incomplete && { uncertifiedChecks: incomplete }),
        provenance: source.provenance,
      };
      if (!selected && options.output)
        install(
          options.output,
          JSON.stringify(response("verify", payload, failure)) + "\n",
          options.overwrite,
          new Map([...source.files, ...files]),
        );
      return { payload, failure };
    } catch (error) {
      invalid(error);
    }
  }
  function finish() {
    if (!batch || cells.length !== batch.length) return [];
    try {
      return verifySet(cells, policy);
    } catch (error) {
      invalid(error);
    }
  }
  return { run: evaluate, finish, files, removed: locks.removed };
}
