import { decode, finite, index, name, object, oneOf, tagged, type Guard, type Decoded } from "../core/codec.js"
import { apply, inverse, translate } from "../geometry/affine.js"
import { place, type Line, type Rect, type Point } from "../geometry/linear.js"
import { contact, type PathLocation } from "../geometry/location.js"
import type { PathEdge } from "../geometry/edge.js"
import type { Path } from "../geometry/path.js"
import type { Placement } from "./snapshot.js"
import type { paths } from "./path.js"

const point = object({ x: finite, y: finite })
const target = { stableKey: name }
const options = { subpath: index }
const side = oneOf("top", "bottom", "left", "right")
const parameter = object({ t: finite }, { edge: index })
const fraction = object({ fraction: finite })
const distance = object({ distanceMm: finite })
type Where = Decoded<typeof side> | Decoded<typeof parameter> | Decoded<typeof fraction> | Decoded<typeof distance>
const where: Guard<Where> = (value, key): value is Where => {
  if (typeof value === "string") return side(value, key)
  if (!value || typeof value !== "object") return false
  if (Object.hasOwn(value, "t")) return parameter(value, key)
  if (Object.hasOwn(value, "fraction")) return fraction(value, key)
  return distance(value, key)
}
const query = tagged("op", {
  ticks: object({ ...target, op: oneOf("ticks"), stepMm: finite, lengthMm: finite }, options),
  nearest: object({ ...target, op: oneOf("nearest"), pointMm: point }, options),
  at: object({ ...target, op: oneOf("at"), where }, { ...options, other: name }),
  contact: object(
    { ...target, op: oneOf("contact"), where, other: name },
    { ...options, otherSubpath: index, offsetMm: point },
  ),
  move: object({ ...target, op: oneOf("move"), where, byMm: point }, options),
  pull: object({ ...target, op: oneOf("pull"), where, byMm: point }, options),
  control: object(
    { ...target, op: oneOf("control"), node: index, side: oneOf("in", "out"), byMm: point },
    { ...options, mode: oneOf("cusp", "smooth", "symmetric") },
  ),
})
export type PathQuery = Decoded<typeof query>
type Location = Readonly<{ edge: number; t: number; pointMm: Point; tangentMm: Line | null; normalMm: Line | null }>
type Contact = Location & Readonly<{ distanceMm: number; angle: number; turn: number }>
export type PathResult = Readonly<{ stableKey: string; subpath: number }> &
  (
    | { op: "ticks"; linesMm: readonly Line[] }
    | { op: "nearest"; locations: readonly Location[] | null }
    | { op: "at"; location: Location; other?: string; corresponding?: Location }
    | { op: "contact"; location: Location; other: string; otherSubpath: number; contacts: readonly Contact[] | null }
    | {
        op: "move" | "pull" | "control"
        affected: readonly string[]
        beforeBoundsMm: Rect
        afterBoundsMm: Rect
        closed: boolean
        edgesMm: readonly PathEdge[]
      }
  )

function locate(path: Path, at: Where) {
  if (typeof at === "string") return path[at]()
  return path.at("distanceMm" in at ? { distance: at.distanceMm } : at)
}
function describe({ point: pointMm, edge, t, tangent, normal }: PathLocation): Location {
  const pin = { edge, t, pointMm }
  try {
    return { ...pin, tangentMm: tangent(1), normalMm: normal(1) }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    return { ...pin, tangentMm: null, normalMm: null }
  }
}

export function inspectPath(
  placements: readonly Placement[],
  lookup: (key: string) => Placement | undefined,
  read: ReturnType<typeof paths>,
  value: unknown,
): PathResult {
  const request = decode(query, value)
  const { op, stableKey, subpath } = request
  const opts = subpath === undefined ? {} : { subpath }
  const path = read(stableKey, opts)
  const scope = { stableKey, subpath: subpath ?? 0 }
  if (op === "ticks") return { ...scope, op, linesMm: path.ticks({ step: request.stepMm, length: request.lengthMm }) }
  if (op === "nearest") return { ...scope, op, locations: path.nearest(request.pointMm)?.map(describe) ?? null }
  if (op === "at") {
    const pin = locate(path, request.where)
    const result = { ...scope, op, location: describe(pin) } as const
    if (!request.other) return result
    const other = read(request.other, opts)
    return { ...result, other: request.other, corresponding: describe(other.at({ corresponding: pin })) }
  }
  if (op === "contact") {
    const pin = locate(path, request.where)
    const other = read(request.other, request.otherSubpath === undefined ? {} : { subpath: request.otherSubpath })
    const offset = request.offsetMm
    const next = offset ? other.transform(translate(offset.x, offset.y)) : other
    const hits = next.nearest(pin.point)
    return {
      ...scope,
      op,
      location: describe(pin),
      other: request.other,
      otherSubpath: request.otherSubpath ?? 0,
      contacts:
        hits?.map((hit) => {
          const { distance: distanceMm, angle, turn } = contact(pin, hit)
          return { ...describe(hit), distanceMm, angle, turn }
        }) ?? null,
    }
  }

  const placement = lookup(stableKey)
  if (!placement) throw new RangeError("Missing occurrence.")
  const { map } = placement.view,
    back = inverse(map)
  const local = read(stableKey, { ...opts, space: "local" })
  const { x, y } = request.byMm
  let next: Path
  if (op === "control") {
    const tip = path.node(request.node)[request.side]
    if (!tip) throw new RangeError("Missing control.")
    next = local.control(request.node, request.side, apply(back, place(tip, x, y)), { mode: request.mode ?? "cusp" })
  } else {
    const pin = locate(path, request.where)
    const at = local.at({ corresponding: pin })
    const to = apply(back, place(pin.point, x, y))
    if (op === "pull") next = local.pull(at, to)
    else {
      const { path: divided, node } = local.insert(at, { select: true })
      next = divided.move(node, to)
    }
  }
  const preview = next.transform(map)
  return {
    ...scope,
    op,
    affected: placements.filter((p) => p.node === placement.node).map((p) => p.record.stableKey),
    beforeBoundsMm: path.bounds(),
    afterBoundsMm: preview.bounds(),
    closed: preview.closed,
    edgesMm: Array.from({ length: preview.edgeCount }, (_, i) => preview.edge(i)),
  }
}
