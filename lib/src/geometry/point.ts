export type Point = Readonly<{ x: number; y: number }>
export type OffsetPoint = Point & { readonly [K in "left" | "right" | "up" | "down"]: (d: number) => OffsetPoint }
const placed = new WeakSet<object>()

export function isPlaced(value: unknown): value is OffsetPoint {
  return typeof value === "object" && value !== null && placed.has(value)
}

function offset(origin: Point, dx: number, dy: number): OffsetPoint {
  const x = origin.x + dx,
    y = origin.y + dy
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError("Expected finite coordinates.")
  const point = { x, y }
  placed.add(point)
  return Object.freeze(
    Object.defineProperties(point, {
      left: { value: (d: number) => offset(point, -d, 0) },
      right: { value: (d: number) => offset(point, d, 0) },
      up: { value: (d: number) => offset(point, 0, -d) },
      down: { value: (d: number) => offset(point, 0, d) },
    }),
  ) as OffsetPoint
}

export const place = Object.assign(offset, {
  X: (p: Point, dx: number) => offset(p, dx, 0),
  Y: (p: Point, dy: number) => offset(p, 0, dy),
})
