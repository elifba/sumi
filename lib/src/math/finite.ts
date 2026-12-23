export function finite(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError("Expected a finite number.")
  return value
}

// V8 and JavaScriptCore can round Math.hypot differently.
export function hypot(x: number, y: number): number {
  const a = Math.abs(x),
    b = Math.abs(y)
  const max = Math.max(a, b)
  if (max === 0) return 0
  const ratio = Math.min(a, b) / max
  return finite(max * Math.sqrt(1 + ratio * ratio))
}
