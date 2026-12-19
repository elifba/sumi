import { canonical, name } from "../core/codec.js";
import type { Changes, Check, Declaration, Policy, SceneCheck } from "../matrix/check.js";

export function declaration({ id, scope, title, thresholds }: Check): Declaration {
  return { id, scope, title, ...(thresholds && { thresholds }) };
}

export function check(input: SceneCheck): SceneCheck;
export function check(input: Check): Check;
export function check(input: Check): Check {
  if (
    !name(input.id, "id") ||
    !name(input.title, "title") ||
    !["scene", "matrix"].includes(input.scope) ||
    typeof input.run !== "function"
  )
    throw new TypeError("Invalid Check.");
  if (input.thresholds) canonical(input.thresholds);
  return Object.freeze({ ...input });
}

function create(checks: readonly Check[], history: Policy["relaxedFrom"]): Policy {
  const active = Object.freeze([...checks]);
  const relaxedFrom = Object.freeze([...history]);
  function extend({ override = [], add = [], disable = [] }: Changes): Policy {
    const next = new Map(active.map((item) => [item.id, item]));
    const edited = new Set<string>();
    const records = [...relaxedFrom];
    function change(id: string, operation: "override" | "disable") {
      const prior = next.get(id);
      if (!prior || edited.has(id)) throw new TypeError("Unknown or conflicting Check " + id + ".");
      edited.add(id);
      records.push({ ...declaration(prior), operation });
    }
    for (const id of disable) {
      change(id, "disable");
      next.delete(id);
    }
    for (const item of override) {
      change(item.id, "override");
      next.set(item.id, check(item));
    }
    for (const item of add) {
      if (next.has(item.id) || edited.has(item.id))
        throw new TypeError("Duplicate or conflicting Check " + item.id + ".");
      next.set(item.id, check(item));
    }
    return create([...next.values()], records);
  }
  return Object.freeze({ checks: active, relaxedFrom, extend });
}

export function policy(checks: readonly Check[]): Policy {
  return create([], []).extend({ add: checks });
}

export function composePolicies(...policies: readonly Policy[]): Policy {
  const checks = new Map<string, Check>();
  const records = [];
  for (const source of policies) {
    if (!Array.isArray(source.checks) || !Array.isArray(source.relaxedFrom) || typeof source.extend !== "function")
      throw new TypeError("Expected a Policy.");
    for (const entry of source.checks) {
      const item = check(entry);
      const old = checks.get(item.id);
      if (old && (old.run !== item.run || canonical(declaration(old)) !== canonical(declaration(item))))
        throw new TypeError("Conflicting Check " + item.id + ".");
      checks.set(item.id, item);
    }
    records.push(...source.relaxedFrom);
  }
  return create([...checks.values()], records);
}
