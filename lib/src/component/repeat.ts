import { grid, spacing, type Spacing, type GridSpacing } from "./spacing.js"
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
    iteration(nodes, typeof children === "function" ? children(index) : children, id, keys?.[i] ?? String(index))
  }
  return Object.freeze(nodes)
}

type GridRepeat = { id?: string; children: (col: number, row: number) => Child } & (
  | GridSpacing
  | { nx: number; ny: number; d?: never; width?: never; height?: never }
)
type AxisRepeat = Omit<RepeatProps, "n"> & Spacing
function axis(options: AxisRepeat, horizontal: boolean) {
  const { children } = options
  const layout = spacing(options)
  return repeat({
    ...options,
    n: layout.n,
    children: (i) => {
      const offset = layout.offset + layout.d * (i - (options.start ?? 0))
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
  const { id, children } = options
  const {
    cols: nx,
    rows: ny,
    dx,
    dy,
  } = options.d === undefined ? { cols: options.nx, rows: options.ny, dx: 0, dy: 0 } : grid(options)
  if (!validCount(nx) || !validCount(ny) || !Number.isSafeInteger(nx * ny)) throw new RangeError("Invalid Repeat grid.")
  const nodes: VNode[] = []
  if (ny === 0) return Object.freeze(nodes)
  for (let col = 0; col < nx; col++) {
    const key = String(col)
    for (let row = 0; row < ny; row++) {
      const child = children(col, row)
      iteration(
        nodes,
        options.d === undefined
          ? child
          : element("g", { transform: `translate(${col * dx} ${row * dy})`, children: child }),
        id,
        key,
        row,
      )
    }
  }
  return Object.freeze(nodes)
}
export const Repeat = Object.assign(expand, {
  X: (options: AxisRepeat) => axis(options, true),
  Y: (options: AxisRepeat) => axis(options, false),
})
