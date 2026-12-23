export function value(p: number[], t: number): number {
  return p.reduceRight((sum, c) => sum * t + c, 0)
}

export function derivative(p: number[]): number[] {
  return p.slice(1).map((c, i) => c * (i + 1))
}

export function product(a: number[], b: number[]): number[] {
  const result = Array<number>(a.length + b.length - 1).fill(0)
  for (const [i, x] of a.entries()) for (const [j, y] of b.entries()) result[i + j] = (result[i + j] ?? 0) + x * y
  return result
}

export function root(p: number[], left: number, right: number): number {
  const increasing = value(p, left) < 0
  for (let i = 0; i < 56; i++) {
    const mid = (left + right) / 2
    if (mid === left || mid === right) break
    const y = value(p, mid)
    if (increasing ? y < 0 : y > 0) left = mid
    else right = mid
  }
  return (left + right) / 2
}

// Keep derivative roots too. They split [0,1] into monotone intervals and include repeated roots.
export function samples(p: number[]): number[] {
  if (p.length < 2) return [0, 1]
  const result = [0]
  let a = 0
  for (const b of samples(derivative(p)).slice(1)) {
    const low = value(p, a),
      high = value(p, b)
    if ((low < 0 && high > 0) || (low > 0 && high < 0)) result.push(root(p, a, b))
    result.push(b)
    a = b
  }
  return result
}
