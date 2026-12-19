import { inspectScene } from "moyo";
import {
  builtin,
  composePolicies,
  decodeChecks,
  isPolicy,
  verify,
  verifySet,
  repair,
  type Finding,
  type SceneCheck,
  type Policy,
  type CellInspection,
} from "moyo/audit";
import { detail, Failure } from "../error.js";
import { load, source as readSource, type Sources } from "../loader/resolve.js";
import { install, response } from "../output.js";
import type { Options } from "../parse.js";
import { rebase } from "../variant.js";
import { prepare, type Prepared, type Selected } from "./render.js";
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
  const original = await audit.run();
  if (!options.fix) return original;
  const result = await audit.fix(false);
  const item = result.results[0];
  if (!item) throw new Failure("invalid-input", "Expected one repair result.");
  return { ...item, rejection: result.rejection };
}

export async function verification(options: Options, version: string, batch?: readonly Selected[]) {
  const files: Sources = new Map();
  const checks = options.checks.flatMap((path) => saved(path, files));
  const single = batch ? undefined : await singleSource(options, version);
  const locks = await guards(options, version, files, single, batch);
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

  function assess(source: Awaited<ReturnType<typeof singleSource>>, selected?: Selected) {
    const { params, style, profile } = source.selection;
    try {
      const scene = inspectScene(source.tree);
      const evidence = locks.evaluate(scene, source.provenance, selected);
      const { uncertifiedChecks, ...report } = verify(
        { params, scene, style },
        { policy, checks: [...source.checks, ...checks] },
      );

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

      const variantId = source.provenance && "matrix" in source.provenance ? source.provenance.variantId : "";
      const inspection = { variantId, params, style, profile, scene };
      const complete = !incomplete && !evidence?.incomplete && !evidence?.lockViolations.length;
      return { payload, failure, inspection, complete };
    } catch (error) {
      invalid(error);
    }
  }

  function record(source: Prepared, selected: Selected | undefined, assessment = assess(source, selected)) {
    return {
      ...assessment,
      source,
      selected,
      id: assessment.inspection.variantId,
      checks: [...source.checks, ...checks, ...policy.checks],
      findings: assessment.payload.findings,
      provenance: source.provenance,
    };
  }
  type Row = ReturnType<typeof record>;
  const rows: Row[] = [];
  async function evaluate(selected?: Selected) {
    const source = selected ? await prepare(options, version, selected) : single;
    if (!source) throw new Failure("invalid-input", "Expected a Matrix cell.");
    const assessment = assess(source, selected);
    const { payload, failure, inspection } = assessment;
    if (options.fix && source.provenance) {
      rows.push(record(source, selected, assessment));
      return { payload: { ...payload, patched: false }, failure };
    }
    if (selected && policy.checks.some((c) => c.scope === "matrix")) cells.push(inspection);
    if (!selected && options.output)
      install(
        options.output,
        JSON.stringify(response("verify", payload, failure)) + "\n",
        options.overwrite,
        new Map([...source.files, ...files]),
      );
    return { payload, failure };
  }

  function whole(entries: CellInspection[]) {
    try {
      return verifySet(entries, policy);
    } catch (error) {
      invalid(error);
    }
  }

  function review(entries: Row[]) {
    return {
      cells: entries,
      complete: !locks.removed && entries.every((row) => row.complete),
      setFindings: batch ? whole(entries.map((row) => row.inspection)) : [],
    };
  }
  async function fix(shared: boolean) {
    const original = review(rows);
    const { state, safe, patched, rejection } = await repair(
      original,
      async (patches) => {
        const entries: Row[] = [];
        for (const row of rows) {
          row.selected?.signal.throwIfAborted();
          const patch = patches.get(row.id);
          entries.push(patch ? record(await row.source.revise(patch), row.selected) : row);
        }
        return review(entries);
      },
      shared,
    );
    function certified(findings: readonly Finding[]) {
      return findings.map((f) =>
        f.suggest ? { ...f, suggest: f.suggest.map((s) => ({ ...s, safe: safe.has(s) })) } : f,
      );
    }
    const results = state.cells.map((row, index) => {
      const { payload, source, failure } = row;
      const changed = patched && source.provenance.inputsSha256 !== rows[index]?.provenance.inputsSha256;
      let variant = changed ? source.variant : undefined;
      if (variant && options.output) {
        variant = rebase(variant, options.output);
        install(
          options.output,
          JSON.stringify(variant) + "\n",
          options.overwrite,
          new Map([...source.files, ...files]),
        );
      }
      return {
        payload: {
          ...payload,
          findings: certified(row.findings),
          patched: changed,
          ...(variant && { variant, provenance: variant.provenance }),
        },
        failure,
      };
    });
    return { results, patched, rejection, setFindings: certified(state.setFindings) };
  }
  function finish() {
    if (!batch || cells.length !== batch.length) return [];
    return whole(cells);
  }
  return { run: evaluate, finish, fix, files, removed: locks.removed };
}
