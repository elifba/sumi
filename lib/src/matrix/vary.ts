import type { Point } from "../geometry/index.js";
import { clamp, isNumeric, type Numeric, type Schema, type Values } from "./param.js";

type Variable = { key: string; field: Numeric; value: number };

function dot(a: Point, b: Point): number {
  return a.x * b.x + a.y * b.y;
}

// A finite difference on each free axis gives the columns of the local Jacobian.
export function vary(
  schema: Schema,
  keys: readonly string[],
  warm: Values<Schema>,
  goal: Point,
  evaluate: (patch: Record<string, number>) => Point,
): Record<string, number> | undefined {
  function variable(key: string): Variable {
    const field = schema[key],
      value = warm[key];
    if (!isNumeric(field) || typeof value !== "number") throw new TypeError("Expected a numeric Param.");
    return { key, field, value };
  }
  const [a, b] = keys.map(variable);
  if (!a) return;
  let patch = { [a.key]: a.value, ...(b && { [b.key]: b.value }) };
  let pos = evaluate(patch);
  function slope(axis: Variable): Point {
    const { field, key, value } = axis;
    const h = Math.max(1, Math.abs(value)) * 1e-5;
    const left = clamp(value - h, field),
      right = clamp(value + h, field);
    if (right === left) return { x: 0, y: 0 };
    const p = left === value ? pos : evaluate({ ...patch, [key]: left });
    const q = right === value ? pos : evaluate({ ...patch, [key]: right });
    return { x: (q.x - p.x) / (right - left), y: (q.y - p.y) / (right - left) };
  }
  let damping = 1e-6;
  for (let i = 0; i < 32; i++) {
    const error = { x: goal.x - pos.x, y: goal.y - pos.y };
    const distance = Math.hypot(error.x, error.y);
    if (distance <= Number.EPSILON * Math.max(1, Math.abs(goal.x), Math.abs(goal.y))) return patch;
    const u = slope(a),
      v = b ? slope(b) : { x: 0, y: 0 };
    const aa = dot(u, u),
      bb = dot(v, v),
      ab = dot(u, v);
    if (!(aa + bb > 0)) return;
    const lambda = damping * Math.max(aa, bb);
    const x = dot(u, error),
      y = dot(v, error);
    const det = (aa + lambda) * (bb + lambda) - ab * ab;
    if (!(det > 0)) return;
    let dx = ((bb + lambda) * x - ab * y) / det,
      dy = ((aa + lambda) * y - ab * x) / det;
    // At a bound, solve the remaining free axis again with the constrained displacement.
    if (b) {
      const ax = clamp(a.value + dx, a.field);
      if (ax !== a.value + dx) dy = (y - ab * (ax - a.value)) / (bb + lambda);
      const by = clamp(b.value + dy, b.field);
      if (by !== b.value + dy) dx = (x - ab * (by - b.value)) / (aa + lambda);
    }
    const next = clamp(a.value + dx, a.field);
    const other = b ? clamp(b.value + dy, b.field) : undefined;
    if (next === a.value && other === b?.value) return damping < 1 ? patch : undefined;
    const candidate = { ...patch, [a.key]: next };
    if (b && other !== undefined) candidate[b.key] = other;
    const trial = evaluate(candidate);
    if (Math.hypot(goal.x - trial.x, goal.y - trial.y) < distance) {
      pos = trial;
      a.value = next;
      if (b && other !== undefined) b.value = other;
      patch = candidate;
      damping = Math.max(1e-12, damping / 4);
    } else if (Math.hypot(next - a.value, (other ?? 0) - (b?.value ?? 0)) < 1e-10 && damping < 1) return patch;
    else damping *= 10;
  }
  return;
}
