import { element, type ElementNode } from "../core/vnode.js"
import type { Props } from "../core/vocabulary.js"
import { hatch, type Line, type Point, type Rect, type Region } from "../geometry/index.js"
import { Path as GeometryPath } from "../geometry/path.js"

export type Path = GeometryPath
type PathAttrs = Omit<Props<"path">, "d">
type PathProps = PathAttrs & { line: Line; lines?: never; d?: never }
type Lines = Omit<PathAttrs, "id"> & { lines: readonly Line[]; line?: never; id?: never; d?: never }
type Contour = PathAttrs & { d: GeometryPath | readonly GeometryPath[]; line?: never; lines?: never }

function pair({ x, y }: Point) {
  return x + " " + y
}

function commands(path: GeometryPath): string {
  if (!(path instanceof GeometryPath)) throw new TypeError("Expected a geometry path.")
  const result = ["M", pair(path.node(0).point)]
  for (let i = 0; i < path.edgeCount; i++) {
    const { to, curve } = path.edge(i)
    if (!curve) {
      if (!path.closed || i + 1 !== path.edgeCount) result.push("L", pair(to))
    } else if (curve.kind === "quadratic") result.push("Q", pair(curve.control), pair(to))
    else if (curve.kind === "cubic") result.push("C", pair(curve.first), pair(curve.last), pair(to))
    else
      result.push(
        "A",
        String(curve.rx),
        String(curve.ry),
        String(curve.angle),
        curve.large ? "1" : "0",
        curve.sweep ? "1" : "0",
        pair(to),
      )
  }
  if (path.closed) result.push("Z")
  return result.join(" ")
}
export function Path(options: Lines): readonly ElementNode[]
export function Path(options: PathProps | Contour): ElementNode
export function Path(options: PathProps | Lines | Contour): ElementNode | readonly ElementNode[] {
  if ("d" in options) {
    const { d, ...attrs } = options
    if ("line" in options || "lines" in options || !d) throw new TypeError("Supply only one path input.")
    const paths = d instanceof GeometryPath ? [d] : d
    if (!Array.isArray(paths) || !paths.length) throw new TypeError("Expected one or more geometry paths.")
    return element("path", { ...attrs, d: Array.from(paths, commands).join(" ") })
  }
  if ("lines" in options) {
    const { lines, ...attrs } = options
    if (!Array.isArray(lines) || "line" in options || "id" in options)
      throw new TypeError("Expected independent lines without a shared ID.")
    return Object.freeze(lines.map((line) => Path({ ...attrs, line })))
  }
  const {
    line: { from, to },
    ...props
  } = options
  return element("path", { ...props, d: `M ${from.x} ${from.y} L ${to.x} ${to.y}` })
}

type HatchProps = Omit<Lines, "lines"> & {
  lines?: never
  angle: number
  step: number
  origin?: Point
  limit?: number
} & ({ box: Rect; region?: never } | { region: Region; box?: never })
export function Hatch({ box, region, angle, step, origin, limit, ...props }: HatchProps): readonly ElementNode[] {
  if ("lines" in props) throw new TypeError("Hatch supplies its own lines.")
  return Path({ ...props, lines: hatch(region ?? box, angle, step, origin, limit) })
}
