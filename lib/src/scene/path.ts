import { inverse } from "../geometry/affine.js"
import { contour, type Path } from "../geometry/path.js"
import { definitions } from "../geometry/location.js"
import type { Placement } from "./snapshot.js"

type Options = { subpath?: number; space?: "local" | "mm" }

export function paths(placements: readonly Placement[]) {
  const sources = new Map<object, object>()
  return (stableKey: string, { subpath, space = "mm" }: Options = {}): Path => {
    const placement = placements.find((p) => p.record.stableKey === stableKey)
    const data = placement?.node.path
    if (!placement || !data) throw new RangeError("Select one path occurrence by stableKey.")
    if (space !== "mm" && space !== "local") throw new RangeError("Invalid path space.")
    if (subpath === undefined && data.moves.length !== 1) throw new RangeError("Select one subpath.")
    const i = subpath ?? 0,
      move = data.moves[i]
    if (!Number.isSafeInteger(i) || !move) throw new RangeError("Invalid subpath.")
    const segments = data.segments.slice(move.index, data.moves[i + 1]?.index)
    const closed = segments.at(-1)?.command === "Z"
    if (closed) segments.pop()
    const local = contour(
      move.point,
      segments.map(({ to, curve, quadratic }) => ({
        to,
        curve: quadratic ? { kind: "quadratic", control: quadratic } : (curve ?? null),
      })),
      closed,
    )
    const { map } = placement.view
    if (space === "mm") inverse(map)
    const path = space === "mm" ? local.transform(map) : local
    const key = sources.get(move) ?? {}
    sources.set(move, key)
    definitions.set(path, key)
    return path
  }
}
