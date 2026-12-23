import { finite } from "./finite.js"

export function radians(value: number): number {
  finite(value)
  return Math.abs(value) > Number.MAX_VALUE / Math.PI ? (value / 180) * Math.PI : (value * Math.PI) / 180
}

export function degrees(value: number): number {
  finite(value)
  return finite(Math.abs(value) > Number.MAX_VALUE / 180 ? (value / Math.PI) * 180 : (value * 180) / Math.PI)
}

// Evaluate complementary and opposite angles with the same argument in [-45°, 45°].
function sine(angle: number, shift: number) {
  const reduced = finite(angle) % 360
  const quarter = Math.round(reduced / 90)
  const residual = reduced - 90 * quarter
  const quadrant = (quarter + shift) & 3
  const cosine = quadrant % 2 === 1
  if (!cosine && residual === 0) return 0
  const diagonal = Math.abs(residual) === 45
  const value = diagonal
    ? (cosine ? 1 : Math.sign(residual)) * Math.SQRT1_2
    : cosine
      ? Math.cos(radians(residual))
      : Math.sin(radians(residual))
  return quadrant < 2 ? value : -value
}

export function sin(angle: number): number {
  return sine(angle, 0)
}

export function cos(angle: number): number {
  return sine(angle, 1)
}

export function tan(angle: number): number {
  const reduced = finite(angle) % 180
  if (Math.abs(reduced) === 90) throw new RangeError("Undefined tangent.")
  return reduced === 0 ? 0 : Math.tan(radians(reduced))
}

export function cot(angle: number): number {
  const reduced = finite(angle) % 180
  if (reduced === 0) throw new RangeError("Undefined cotangent.")
  return Math.abs(reduced) === 90 ? 0 : finite(1 / Math.tan(radians(reduced)))
}

export function asin(value: number): number {
  return degrees(Math.asin(finite(value)))
}

export function acos(value: number): number {
  return degrees(Math.acos(finite(value)))
}

export function atan(value: number): number {
  return degrees(Math.atan(finite(value)))
}

export function acot(value: number): number {
  return degrees(Math.atan2(1, finite(value)))
}

export function atan2(y: number, x: number): number {
  if (x === 0 && y === 0) throw new RangeError("The zero vector has no direction.")
  return degrees(Math.atan2(finite(y), finite(x)))
}

export function wrap(value: number, period = 360): number {
  if (finite(period) <= 0) throw new RangeError("Expected a positive period.")
  const rest = finite(value) % period
  if (rest < 0) return (rest + period) % period
  return rest === 0 ? 0 : rest
}

export function turn(from: number, to: number): number {
  return shortest(from, to, 360)
}

function shortest(from: number, to: number, period: number): number {
  if (finite(period) <= 0) throw new RangeError("Expected a positive period.")
  const a = finite(from) % period,
    b = finite(to) % period
  // Keep tiny negative turns near zero. Only rebase if the signed remainders overflow.
  const diff = Number.isFinite(b - a) ? (b - a) % period : wrap(b, period) - wrap(a, period)
  if (diff === 0) return 0
  if (diff >= period / 2) return diff - period
  if (diff < -period / 2) return diff + period
  return diff
}

export function lerpAngle(from: number, to: number, t: number, { period = 360 } = {}): number {
  const delta = shortest(from, to, period)
  if (t === 1) return wrap(to, period)
  const start = wrap(from, period)
  const step = (finite(t) * delta) % period
  return wrap(step > 0 && start >= period - step ? start - (period - step) : start + step, period)
}
