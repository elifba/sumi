import { element, iteration, type Child, type VNode } from "../core/vnode.js"

type RepeatProps = {
  id?: string
  n: number
  start?: number
  keys?: readonly string[]
  children: Child | ((index: number) => Child)
}

function validCount(n: number) {
  return Number.isInteger(n) && n >= 0 && n < 2 ** 32
}

function repeat({ id, n, start = 0, keys, children }: RepeatProps): readonly VNode[] {
  if (!validCount(n) || !Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(n + start))
    throw new RangeError("Expected a nonnegative repeat count and start.")
  if (
    keys &&
    (keys.length !== n ||
      new Set(keys).size !== n ||
      Array.from(keys).some((key) => typeof key !== "string" || !/^[a-zA-Z0-9-]+$/.test(key)))
  )
    throw new TypeError("Expected one distinct repeat key per iteration.")
  const nodes: VNode[] = []
  for (let i = 0; i < n; i++) {
    const index = start + i
    iteration(nodes, typeof children === "function" ? children(index) : children, [
      { id, key: keys?.[i] ?? String(index) },
    ])
  }
  return Object.freeze(nodes)
}

type GridRepeat = { id?: string; nx: number; ny: number; children: (col: number, row: number) => Child }
type AxisRepeat = RepeatProps & { d: number }
function axis({ d, children, ...options }: AxisRepeat, horizontal: boolean) {
  if (!Number.isFinite(d)) throw new RangeError("Invalid Repeat spacing.")
  return repeat({
    ...options,
    children: (i) => {
      const offset = d * (i - (options.start ?? 0))
      return element("g", {
        transform: horizontal ? `translate(${offset} 0)` : `translate(0 ${offset})`,
        children: typeof children === "function" ? children(i) : children,
      })
    },
  })
}
function expand(options: RepeatProps): readonly VNode[]
function expand(options: GridRepeat): readonly VNode[]
function expand(options: RepeatProps | GridRepeat): readonly VNode[] {
  if ("n" in options) return repeat(options)
  const { nx, ny, id, children } = options
  if (!validCount(nx) || !validCount(ny) || !Number.isSafeInteger(nx * ny)) throw new RangeError("Invalid Repeat grid.")
  const nodes: VNode[] = []
  if (ny === 0) return Object.freeze(nodes)
  for (let col = 0; col < nx; col++) {
    const outer = { id, key: String(col) }
    for (let row = 0; row < ny; row++)
      iteration(nodes, children(col, row), [outer, { id: undefined, key: String(row) }])
  }
  return Object.freeze(nodes)
}
export const Repeat = Object.assign(expand, {
  X: (options: AxisRepeat) => axis(options, true),
  Y: (options: AxisRepeat) => axis(options, false),
})
