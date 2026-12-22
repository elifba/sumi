export function finite(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError("Expected a finite number.")
  return value
}
