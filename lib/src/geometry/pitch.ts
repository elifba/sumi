import { hypot } from "../math/finite.js"
import { atan2 } from "../math/angle.js"
import type { Line } from "./index.js"

type Stroke = Line & { width?: number }
export class UnknownWidthError extends RangeError {
  readonly code = "unknown-width"
  override readonly name = "UnknownWidthError"
}
export function pitch(lines: readonly Stroke[], basis: "centerline" | "ink" = "centerline"): number[] {
  if (!lines.length) return []
  let length = 0,
    nx = 0,
    ny = 0
  for (const { from, to } of lines) {
    const x = to.x - from.x,
      y = to.y - from.y
    const size = hypot(x, y)
    if (!size || !Number.isFinite(size)) throw new RangeError("Undefined line direction.")
    if (size > length) {
      length = size
      nx = -y / size
      ny = x / size
    }
  }
  let min = 0,
    max = 0
  const offsets = lines
    .map(({ from, to, width }) => {
      const dx = to.x - from.x,
        dy = to.y - from.y
      const turn = atan2(nx * dx + ny * dy, ny * dx - nx * dy)
      const angle = turn > 90 ? turn - 180 : turn < -90 ? turn + 180 : turn
      min = Math.min(min, angle)
      max = Math.max(max, angle)
      if (max - min > 0.001) throw new RangeError("Select parallel lines for pitch.")
      return {
        offset: ((from.x + to.x) * nx + (from.y + to.y) * ny) / 2,
        radius: basis === "ink" ? (width ?? 0) / 2 : 0,
      }
    })
    .toSorted((a, b) => a.offset - b.offset)
  const distinct: typeof offsets = []
  for (const current of offsets) {
    const previous = distinct.at(-1)
    if (previous) {
      const difference = current.offset - previous.offset
      if (
        difference <=
        32 * Number.EPSILON * Math.max(1, length, Math.abs(current.offset), Math.abs(previous.offset))
      ) {
        previous.radius = Math.max(previous.radius, current.radius)
        continue
      }
    }
    distinct.push(current)
  }
  if (distinct.length < 2) throw new RangeError("Select at least two distinct lines for pitch.")
  if (basis === "ink" && lines.some(({ width }) => width === undefined || !Number.isFinite(width) || width < 0))
    throw new UnknownWidthError("Unknown stroke width.")
  const gaps: number[] = []
  let previous = distinct[0]
  for (const current of distinct.slice(1)) {
    if (previous) gaps.push(Math.max(0, current.offset - previous.offset - current.radius - previous.radius))
    previous = current
  }
  return gaps
}
