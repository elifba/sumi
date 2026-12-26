import { auto, type Measure } from "./layout.js"
import { grid, spacing, offset, validate, limit, maxCount, type Spacing, type GridSpacing } from "./spacing.js"
import { element, iteration, type Child, type VNode } from "../core/vnode.js"

type RepeatProps = {
  id?: string
  n: number
  start?: number
  keys?: readonly string[]
  children: Child | ((index: number) => Child)
}

function validCount(n: number) {
  return Number.isInteger(n) && n >= 0 && n <= maxCount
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
function translate(child: Child, distance: number, horizontal: boolean) {
  return element("g", {
    transform: horizontal ? `translate(${distance} 0)` : `translate(0 ${distance})`,
    children: child,
  })
}

function uniform(options: AxisRepeat, horizontal: boolean, layout: ReturnType<typeof spacing>, origin: number) {
  const { children, start = 0 } = options
  return repeat({
    ...options,
    n: layout.n,
    children: (i) =>
      translate(
        typeof children === "function" ? children(i) : children,
        layout.offset + layout.d * (i - start) - origin,
        horizontal,
      ),
  })
}

function measured(options: AxisRepeat, horizontal: boolean, measure: Measure) {
  const { children, span, start = 0, n, gap = 0, d, align } = options
  if (typeof children !== "function") {
    const extent = measure(children, horizontal)
    return uniform(options, horizontal, spacing({ ...options, size: extent.size }), extent.origin)
  }
  validate(options)
  if (span === undefined || !Number.isSafeInteger(start) || start < 0) throw new RangeError("Invalid Repeat range.")
  const items: { child: Child; position: number }[] = []
  let next = 0,
    end = 0
  for (let i = 0; n === undefined ? next < span : i < n; i++) {
    if (i >= 100000 || !Number.isSafeInteger(start + i)) throw new RangeError("Repeat measurement limit exceeded.")
    const child = children(start + i)
    const { size, origin } = measure(child, horizontal)
    const edge = next + size
    if (edge > span + Number.EPSILON * span) {
      if (n !== undefined) throw new RangeError("The items do not fit in the span.")
      break
    }
    items.push({ child, position: next - origin })
    end = Math.max(end, edge)
    next += d ?? size + gap
  }
  const rest = Math.max(0, span - end)
  const extra = (n !== undefined || align === "between") && items.length > 1 ? rest / (items.length - 1) : 0
  return repeat({
    ...options,
    n: items.length,
    children: (index) => {
      const i = index - start
      const item = items[i]
      if (!item) throw new RangeError("Missing Repeat item.")
      return translate(item.child, item.position + (extra ? i * extra : offset(align, rest)), horizontal)
    },
  })
}

function axis(options: AxisRepeat, horizontal: boolean) {
  if (options.size === "auto") return Object.freeze([auto((measure) => measured(options, horizontal, measure))])
  return uniform(options, horizontal, spacing(options), 0)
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
  if (!validCount(nx) || !validCount(ny)) throw new RangeError("Invalid Repeat grid.")
  limit(nx * ny)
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
export const Repeat = Object.freeze(
  Object.assign(expand, {
    X: (options: AxisRepeat) => axis(options, true),
    Y: (options: AxisRepeat) => axis(options, false),
  }),
)
