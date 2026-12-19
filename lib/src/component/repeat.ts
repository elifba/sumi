import { iteration, type Child, type VNode } from "../core/vnode.js";

type RepeatProps = {
  id?: string;
  n: number;
  start?: number;
  keys?: readonly string[];
  children: Child | ((index: number) => Child);
};

export function Repeat({ id, n, start = 0, keys, children }: RepeatProps): readonly VNode[] {
  if (
    !Number.isSafeInteger(n) ||
    n < 0 ||
    !Number.isSafeInteger(start) ||
    start < 0 ||
    !Number.isSafeInteger(n + start)
  )
    throw new RangeError("Expected a nonnegative repeat count and start.");
  if (
    keys &&
    (keys.length !== n ||
      new Set(keys).size !== n ||
      Array.from(keys).some((key) => typeof key !== "string" || !/^[a-zA-Z0-9-]+$/.test(key)))
  )
    throw new TypeError("Expected one distinct repeat key per iteration.");
  return Object.freeze(
    Array.from({ length: n }, (_, i) =>
      iteration(typeof children === "function" ? children(start + i) : children, id, keys?.[i] ?? String(start + i)),
    ).flat(),
  );
}
