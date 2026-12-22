export type Unit = "mm" | "cm" | "in" | "pt" | "px"
const millimeters = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, px: 25.4 / 96 }

export function convertUnit(value: number, from: Unit, to: Unit): number {
  if (!Number.isFinite(value)) throw new RangeError("Invalid unit conversion.")
  const result = value * (millimeters[from] / millimeters[to])
  if (!Number.isFinite(result)) throw new RangeError("Invalid unit conversion.")
  return result
}

export type Size = { width: number; height: number; unit?: Unit; name?: string }
export type Paper = Readonly<
  Required<Size> & {
    with: (changes: Partial<Size>) => Paper
    rotate: () => Paper
    portrait: () => Paper
    landscape: () => Paper
  }
>

function paper({ width, height, unit = "mm", name = "custom" }: Size): Paper {
  if (![width, height].every((n) => Number.isFinite(n) && n > 0))
    throw new RangeError("Expected positive paper dimensions.")
  if (!Object.hasOwn(millimeters, unit)) throw new RangeError("Unknown canvas unit.")
  if (typeof name !== "string" || !name.trim()) throw new TypeError("Expected a paper name.")
  const rotate = () => paper({ width: height, height: width, unit, name })
  const result: Paper = Object.freeze({
    width,
    height,
    unit,
    name,
    rotate,
    with: (changes: Partial<Size>) => paper({ width, height, unit, name, ...changes }),
    portrait: () => (width > height ? rotate() : result),
    landscape: () => (height > width ? rotate() : result),
  })
  return result
}

export const Paper = Object.freeze(
  Object.assign(paper, {
    a3: paper({ name: "a3", width: 297, height: 420 }),
    a4: paper({ name: "a4", width: 210, height: 297 }),
    a5: paper({ name: "a5", width: 148, height: 210 }),
    a6: paper({ name: "a6", width: 105, height: 148 }),
    us: paper({ name: "us", width: 216, height: 279 }),
    business: paper({ name: "business", width: 85, height: 55 }),
    icon64: paper({ name: "icon64", width: 64, height: 64, unit: "px" }),
  } as const),
)
