import { decimal } from "../core/decimal.js"
import { finite } from "./finite.js"

export * from "./angle.js"

export function round(value: number, digits: number): number {
  if (!Number.isInteger(digits) || digits < 0 || digits > 100) throw new RangeError("Expected 0 to 100 decimal places.")
  return Number(decimal(value, digits))
}

export function zero(value: number, tolerance: number): boolean {
  return equal(value, 0, tolerance)
}

export function equal(a: number, b: number, tolerance: number): boolean {
  if (finite(tolerance) < 0) throw new RangeError("Expected a nonnegative tolerance.")
  return Math.abs(finite(a) - finite(b)) <= tolerance
}

export function clamp(value: number, min: number, max: number): number {
  if (finite(min) > finite(max)) throw new RangeError("Invalid interval.")
  return Math.min(max, Math.max(min, finite(value)))
}

export function lerp(a: number, b: number, t: number): number {
  finite(a)
  finite(b)
  finite(t)
  if (t === 1) return b
  const span = b - a
  return finite(Number.isFinite(span) ? a + t * span : (1 - t) * a + t * b)
}

export function remap(value: number, from: number, to: number, start: number, end: number): number {
  if (finite(from) === finite(to)) throw new RangeError("Empty input interval.")
  const span = to - from,
    offset = finite(value) - from
  const t =
    Number.isFinite(span) && Number.isFinite(offset) ? offset / span : (value / 2 - from / 2) / (to / 2 - from / 2)
  return lerp(start, end, t)
}

export function count(span: number, step: number): number {
  if (finite(span) < 0 || finite(step) <= 0) throw new RangeError("Expected a nonnegative span and a positive step.")
  const ratio = span / step
  const next = Math.ceil(ratio)
  if (!Number.isSafeInteger(next)) throw new RangeError("Too many intervals.")
  // Only promote the immediate floating-point predecessor of an integer (e.g. 0.3 / 0.1).
  return next - ratio <= Number.EPSILON * ratio ? next : Math.floor(ratio)
}

export function steps(start: number, end: number, step: number, { limit = 1000 } = {}): readonly number[] {
  const span = finite(end) - finite(start)
  let n = count(span, step)
  // Subtraction at an offset can lose precision at the scale of the endpoints.
  const error = Math.min(step / 4, 2 * Number.EPSILON * Math.max(Math.abs(start), Math.abs(end), span))
  const aligned = (i: number) => Math.abs(start + i * step - end) <= error
  if (start !== 0 && span > 0 && !aligned(n) && aligned(n + 1)) n++
  if (!Number.isSafeInteger(limit) || limit < 1 || n >= limit || n >= 0xffffffff)
    throw new RangeError("Too many steps.")
  return Object.freeze(
    Array.from({ length: n + 1 }, (_, i) => (i === 0 ? start : i === n && aligned(i) ? end : finite(start + i * step))),
  )
}

export function snap(value: number, step: number, origin = 0): number {
  if (finite(step) <= 0) throw new RangeError("Expected a positive step.")
  const offset = (finite(value) - finite(origin)) / step
  // Decimal steps can put a half-step one or two floating-point units below the tie.
  const scale = Math.max(1, Math.abs(offset), Math.max(Math.abs(value), Math.abs(origin)) / step)
  const tolerance = Math.min(1e-10, 2 * Number.EPSILON * scale)
  const index = Math.round(offset + tolerance)
  if (!Number.isSafeInteger(index)) throw new RangeError("Too many intervals.")
  return finite(origin + index * step)
}
