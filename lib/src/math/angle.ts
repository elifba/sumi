import { finite } from "./finite.js"

export function radians(degrees: number): number {
  finite(degrees)
  return Math.abs(degrees) > Number.MAX_VALUE / Math.PI ? (degrees / 180) * Math.PI : (degrees * Math.PI) / 180
}

export function degrees(radians: number): number {
  finite(radians)
  return finite(Math.abs(radians) > Number.MAX_VALUE / 180 ? (radians / Math.PI) * 180 : (radians * 180) / Math.PI)
}

export function sin(angle: number): number {
  const turn = finite(angle) % 360
  return turn % 180 === 0 ? 0 : Math.sin(radians(turn))
}

export function cos(angle: number): number {
  const turn = finite(angle) % 360
  return Math.abs(turn % 180) === 90 ? 0 : Math.cos(radians(turn))
}

export function tan(angle: number): number {
  const turn = finite(angle) % 180
  if (Math.abs(turn) === 90) throw new RangeError("Undefined tangent.")
  return turn === 0 ? 0 : Math.tan(radians(turn))
}

export function cot(angle: number): number {
  const turn = finite(angle) % 180
  if (turn === 0) throw new RangeError("Undefined cotangent.")
  return Math.abs(turn) === 90 ? 0 : finite(1 / Math.tan(radians(turn)))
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
  const diff = ((finite(to) % 360) - (finite(from) % 360)) % 360
  if (diff >= 180) return diff - 360
  if (diff < -180) return diff + 360
  return diff === 0 ? 0 : diff
}
