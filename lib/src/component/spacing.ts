import { count as intervals } from "../math/index.js"
type Alignment = "start" | "center" | "end" | "between"
type Sized = { span: number; size: number | "auto"; align?: Alignment }
export type Spacing =
  | { n: number; d: number; span?: never; size?: never; gap?: never; align?: never }
  | { span: number; d: number; size?: never; gap?: never; n?: never; align?: never }
  | (Sized &
      (
        | { d: number; gap?: never; n?: never }
        | { gap: number; d?: never; n?: never }
        | { n: number; d?: never; gap?: never }
      ))

type Step = number | readonly [number, number]
export type GridSpacing = { d: Step } & ({ nx: number; width?: never } | { width: number; nx?: never }) &
  ({ ny: number; height?: never } | { height: number; ny?: never })

type Inputs<T> = { [K in keyof T & string]?: T[K] | undefined }

function positive(value: number) {
  return Number.isFinite(value) && value > 0
}

export const maxCount = 200000
export function limit(n: number) {
  if (n > maxCount) throw new RangeError("SVG expansion limit exceeded.")
  return n
}

function count(n: number | undefined, span: number | undefined, d: number): number {
  if (!Number.isFinite(d)) throw new RangeError("Expected a finite step.")
  if (span === undefined && n !== undefined) return limit(n)
  if (n !== undefined || span === undefined || !positive(span) || d <= 0)
    throw new RangeError("Supply a count or a positive span and step.")
  // Keep the exact quotient. Cropped patterns can start just inside the boundary.
  return limit(Math.ceil(span / d))
}

export function grid({ nx, ny, width, height, d }: Inputs<GridSpacing> & { d: Step }) {
  const [dx, dy] = typeof d === "number" ? [d, d] : d
  const cols = count(nx, width, dx)
  const rows = count(ny, height, dy)
  limit(cols * rows)
  return { cols, rows, dx, dy }
}

export function spacing({ n, d, size, gap, span, align }: Inputs<Spacing>) {
  if (size === "auto") throw new TypeError("Measure the item before placement.")
  if (size === undefined) {
    if (gap !== undefined || align !== undefined || d === undefined) throw new TypeError("Invalid spacing.")
    return { n: count(n, span, d), d, offset: 0 }
  }
  if (span === undefined || !positive(size)) throw new RangeError("Expected a positive span and size.")
  validate({ span, n, gap, d, align })
  if (n !== undefined) {
    if (n * size > span + Number.EPSILON * span) throw new RangeError("The items do not fit in the span.")
    d = n > 1 ? (span - size) / (n - 1) : 0
  } else {
    if (gap !== undefined) {
      d = size + gap
    }
    if (d === undefined || !positive(d)) throw new RangeError("Expected a positive step.")
    n = size > span + Number.EPSILON * span ? 0 : 1 + intervals(Math.max(0, span - size), d)
  }
  limit(n)
  const rest = Math.max(0, span - size - (n - 1) * d)
  if (align === "between" && n > 1) d = (span - size) / (n - 1)
  return { n, d, offset: offset(align, rest) }
}

export function offset(align: Alignment | undefined, rest: number): number {
  return align === "end" ? rest : align === "center" ? rest / 2 : 0
}

export function validate({ span, n, gap, d, align }: Inputs<Spacing>) {
  if (span === undefined || !positive(span) || [n, d, gap].filter((v) => v !== undefined).length !== 1)
    throw new RangeError("Supply a positive span with one count, step or gap.")
  if (n !== undefined && (!Number.isSafeInteger(n) || n < 1)) throw new RangeError("Expected a positive count.")
  if (gap !== undefined && (!Number.isFinite(gap) || gap < 0)) throw new RangeError("Expected a nonnegative gap.")
  if (d !== undefined && !positive(d)) throw new RangeError("Expected a positive step.")
  if (align !== undefined && !["start", "center", "end", "between"].includes(align))
    throw new TypeError("Invalid alignment.")
}
