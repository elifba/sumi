import { apply, translate, type Affine } from "./affine.js"
import { copyCurve, divide, mapCurve, position, same, type PathCurve, type PathEdge } from "./edge.js"
import { curveBounds, type Arc, type Cubic } from "./curve.js"
import { distance, lerp, place, type Point, type Line, type Rect } from "./linear.js"
import { along, extreme, lengths, locate, nearest, type PathLocation, type PathPosition } from "./location.js"

export type PathNode = Readonly<{ point: Point; in?: Point; out?: Point }>
type NodeRef = number | PathNode
type Where = PathPosition | PathLocation
type Vertex = { point: Point; curve: PathCurve; id: symbol }
type Side = "in" | "out"
type Mode = "cusp" | "smooth" | "symmetric"
type Insertion = Readonly<{ path: Path; node: PathNode }>
const identities = new WeakMap<PathNode, symbol>()

function vertex(point: Point, curve: PathCurve = null): Vertex {
  return { point: position(point), curve: copyCurve(curve), id: Symbol() }
}

function index(i: number, size: number) {
  if (!Number.isSafeInteger(i) || i < 0 || i >= size) throw new RangeError("Invalid path index.")
  return i
}

function fresh(v: Vertex): Vertex {
  return { ...v, id: Symbol() }
}

function controlPoint(curve: PathCurve, side: Side): Point | undefined {
  if (curve?.kind === "quadratic") return curve.control
  if (curve?.kind === "cubic") return side === "in" ? curve.last : curve.first
}

function reverseCurve(c: PathCurve): PathCurve {
  if (c?.kind === "cubic") return copyCurve({ kind: c.kind, first: c.last, last: c.first })
  if (c?.kind === "arc") return copyCurve({ ...c, sweep: !c.sweep })
  return c
}

function change(vertices: Vertex[], i: number, side: Side, p: Point) {
  const k = side === "in" ? (i + vertices.length - 1) % vertices.length : i
  const v = vertices[k],
    c = v?.curve
  if (!v || !c || c.kind === "arc") throw new RangeError("No control on this side.")
  const curve = c.kind === "quadratic" ? { ...c, control: p } : { ...c, [side === "in" ? "last" : "first"]: p }
  vertices[k] = { ...v, curve: copyCurve(curve) }
}

export function path(start: Point): Path {
  return new Path([vertex(start)], false)
}

// Import a whole contour in one pass, without rebuilding each prefix.
export function contour(start: Point, edges: readonly { to: Point; curve: PathCurve }[], closed: boolean): Path {
  const vertices: Vertex[] = []
  let point = start
  for (const edge of edges) {
    vertices.push(vertex(point, edge.curve))
    point = edge.to
  }
  vertices.push(vertex(point))
  const result = new Path(vertices, false)
  return closed ? result.close() : result
}

export class Path {
  readonly #vertices: readonly Vertex[]
  readonly closed: boolean
  constructor(vertices: readonly Vertex[], closed: boolean) {
    this.#vertices = vertices
    this.closed = closed
    for (const [i, v] of vertices.entries()) {
      if (v.curve?.kind === "arc" && same(v.point, this.#vertex((i + 1) % vertices.length).point))
        throw new RangeError("An arc needs distinct endpoints.")
    }
    Object.freeze(this)
  }

  get nodeCount(): number {
    return this.#vertices.length
  }
  get edgeCount(): number {
    return this.nodeCount - (this.closed ? 0 : 1)
  }

  #index(ref: NodeRef): number {
    if (typeof ref === "number") return index(ref, this.nodeCount)
    const id = identities.get(ref)
    return index(
      this.#vertices.findIndex((v) => v.id === id),
      this.nodeCount,
    )
  }

  #vertex(i: number): Vertex {
    const v = this.#vertices[i]
    if (!v) throw new RangeError("Invalid path node.")
    return v
  }

  node(ref: NodeRef): PathNode {
    const i = this.#index(ref),
      v = this.#vertex(i)
    const incoming = controlPoint(this.#vertex((i + this.nodeCount - 1) % this.nodeCount).curve, "in")
    const outgoing = controlPoint(v.curve, "out")
    const result = Object.freeze({
      point: v.point,
      ...(incoming && { in: incoming }),
      ...(outgoing && { out: outgoing }),
    })
    identities.set(result, v.id)
    return result
  }

  edge(i: number): PathEdge {
    const v = this.#vertex(index(i, this.edgeCount))
    return Object.freeze({ from: v.point, to: this.#vertex((i + 1) % this.nodeCount).point, curve: v.curve })
  }

  #append(to: Point, curve: PathCurve): Path {
    if (this.closed) throw new RangeError("Open the path before appending.")
    const vertices = this.#vertices.slice()
    vertices[vertices.length - 1] = { ...this.#vertex(vertices.length - 1), curve: copyCurve(curve) }
    vertices.push(vertex(to))
    return new Path(vertices, false)
  }

  line(to: Point): Path {
    return this.#append(to, null)
  }
  quadratic(control: Point, to: Point): Path {
    return this.#append(to, { kind: "quadratic", control })
  }
  cubic(first: Point, last: Point, to: Point): Path {
    return this.#append(to, { kind: "cubic", first, last })
  }
  arc(to: Point, options: Arc | Omit<Arc, "kind">): Path {
    return this.#append(to, { ...options, kind: "arc" })
  }

  close(): Path {
    if (this.closed) return this
    if (this.nodeCount < 2) throw new RangeError("Cannot close a path with fewer than two nodes.")
    const merge = this.edgeCount > 0 && same(this.#vertex(0).point, this.#vertex(this.nodeCount - 1).point)
    return new Path(merge ? this.#vertices.slice(0, -1) : this.#vertices, true)
  }

  open(ref: NodeRef = 0): Path {
    if (!this.closed) return this
    const i = this.#index(ref)
    return new Path([...this.#vertices.slice(i), ...this.#vertices.slice(0, i), vertex(this.#vertex(i).point)], false)
  }

  length(tolerance = 0.001): number | null {
    return lengths(this, tolerance / 4)?.total ?? null
  }
  bounds(): Rect {
    const p = this.#vertex(0).point
    let x = p.x,
      y = p.y,
      right = x,
      bottom = y
    for (let i = 0; i < this.edgeCount; i++) {
      const { from, to, curve } = this.edge(i)
      const box = curve ? curveBounds(from, to, curve) : { ...to, width: 0, height: 0 }
      x = Math.min(x, box.x)
      y = Math.min(y, box.y)
      right = Math.max(right, box.x + box.width)
      bottom = Math.max(bottom, box.y + box.height)
    }
    return { x, y, width: right - x, height: bottom - y }
  }

  at(where: Where): PathLocation {
    return locate(this, where)
  }
  nearest(point: Point): readonly PathLocation[] | null {
    return nearest(this, point)
  }
  top(): PathLocation {
    return extreme(this, "top")
  }
  bottom(): PathLocation {
    return extreme(this, "bottom")
  }
  left(): PathLocation {
    return extreme(this, "left")
  }
  right(): PathLocation {
    return extreme(this, "right")
  }
  along({ step, limit = 1000 }: { step: number; limit?: number }): readonly PathLocation[] {
    return along(this, step, limit)
  }
  ticks({ step, length, limit = 1000 }: { step: number; length: number; limit?: number }): readonly Line[] {
    return Object.freeze(along(this, step, limit).map((pin) => pin.normal(length)))
  }

  replace(i: number, curve: PathCurve): Path {
    const v = this.#vertex(index(i, this.edgeCount))
    return new Path(this.#vertices.with(i, { ...v, curve: copyCurve(curve) }), this.closed)
  }

  move(ref: NodeRef, to: Point): Path {
    const i = this.#index(ref),
      v = this.#vertex(i)
    const target = position(to)
    if (same(target, v.point)) return this
    const map = translate(target.x - v.point.x, target.y - v.point.y)
    const vertices = this.#vertices.with(i, { ...v, point: target })
    const previous = this.#vertex((i + this.nodeCount - 1) % this.nodeCount).curve
    if (previous?.kind === "cubic") change(vertices, i, "in", apply(map, previous.last))
    if (v.curve?.kind === "cubic") change(vertices, i, "out", apply(map, v.curve.first))
    return new Path(vertices, this.closed)
  }

  control(ref: NodeRef, side: Side, to: Point, { mode = "cusp" }: { mode?: Mode } = {}): Path {
    if (side !== "in" && side !== "out") throw new TypeError("Invalid control side.")
    const i = this.#index(ref),
      vertices = this.#vertices.slice()
    change(vertices, i, side, to)
    if (mode !== "cusp") {
      if (mode !== "smooth" && mode !== "symmetric") throw new TypeError("Invalid control mode.")
      const previous = this.#vertex((i + this.nodeCount - 1) % this.nodeCount).curve
      const { point, curve } = this.#vertex(i)
      if (previous?.kind !== "cubic" || curve?.kind !== "cubic" || same(point, to))
        throw new RangeError("Expected two cubic controls and a direction.")
      const radius =
        mode === "symmetric" ? 1 : distance(point, side === "in" ? curve.first : previous.last) / distance(point, to)
      if (!radius) throw new RangeError("The opposite control has no direction.")
      change(vertices, i, side === "in" ? "out" : "in", lerp(point, to, -radius))
    }
    return new Path(vertices, this.closed)
  }

  #align(ref: NodeRef, side: Side, mode: "smooth" | "symmetric"): Path {
    const p = this.node(ref)[side]
    if (!p) throw new RangeError("No control on this side.")
    return this.control(ref, side, p, { mode })
  }
  smooth(ref: NodeRef, side: Side = "out"): Path {
    return this.#align(ref, side, "smooth")
  }
  symmetric(ref: NodeRef, side: Side = "out"): Path {
    return this.#align(ref, side, "symmetric")
  }

  pull(where: Where, to: Point): Path {
    const { edge, t, point } = this.at(where)
    const curve = this.edge(edge).curve
    if (!curve || curve.kind === "arc" || t === 0 || t === 1) throw new RangeError("Select the interior of a Bézier.")
    const shift = (p: Point, w: number) => place(p, (to.x - point.x) * w, (to.y - point.y) * w)
    if (curve.kind === "quadratic")
      return this.replace(edge, { kind: "quadratic", control: shift(curve.control, 1 / (2 * t * (1 - t))) })
    // The minimum squared displacement of the two controls under the point constraint.
    const a = 3 * t * (1 - t) ** 2,
      b = 3 * t * t * (1 - t),
      sum = a * a + b * b
    return this.replace(edge, { kind: "cubic", first: shift(curve.first, a / sum), last: shift(curve.last, b / sum) })
  }

  transform(map: Affine, { nodes }: { nodes?: readonly NodeRef[] } = {}): Path {
    if (map.length !== 6 || !map.every(Number.isFinite)) throw new RangeError("Invalid transformation.")
    const selected = nodes && new Set(nodes.map((n) => this.#index(n)))
    const vertices = this.#vertices.map(({ point, curve, id }, i) => {
      const start = !selected || selected.has(i),
        end = !selected || selected.has((i + 1) % this.nodeCount)
      if (start && end) curve = mapCurve(curve, map)
      else if (curve?.kind === "cubic") {
        if (start) curve = { ...curve, first: apply(map, curve.first) }
        if (end) curve = { ...curve, last: apply(map, curve.last) }
      }
      return { point: start ? position(apply(map, point)) : point, curve: copyCurve(curve), id }
    })
    return new Path(vertices, this.closed)
  }

  #insert(where: Where): [Path, number] {
    const { edge: i, t } = this.at(where)
    if (t === 0 || t === 1) return [this, (i + t) % this.nodeCount]
    const [left, point, right] = divide(this.edge(i), t)
    const vertices = this.#vertices.with(i, { ...this.#vertex(i), curve: copyCurve(left) })
    vertices.splice(i + 1, 0, vertex(point, right))
    return [new Path(vertices, this.closed), i + 1]
  }

  insert(where: Where): Path
  insert(where: Where, options: { select: true }): Insertion
  insert(where: Where, options?: { select: true }): Path | Insertion {
    const [result, i] = this.#insert(where)
    return options?.select ? Object.freeze({ path: result, node: result.node(i) }) : result
  }

  split(where: Where): readonly [Path, Path] {
    if (this.closed) throw new RangeError("Open the path before splitting.")
    const [result, i] = this.#insert(where)
    if (i === 0 || i === result.nodeCount - 1) throw new RangeError("Select an interior location.")
    return [
      new Path([...result.#vertices.slice(0, i).map(fresh), vertex(result.#vertex(i).point)], false),
      new Path(result.#vertices.slice(i).map(fresh), false),
    ]
  }

  join(other: Path): Path {
    if (this.closed || other.closed || !same(this.#vertex(this.nodeCount - 1).point, other.#vertex(0).point))
      throw new RangeError("Join open paths at matching endpoints.")
    return new Path([...this.#vertices.slice(0, -1), ...other.#vertices].map(fresh), false)
  }

  reverse(): Path {
    const n = this.nodeCount
    const vertices = this.#vertices.map((_, j) => {
      const i = this.closed ? (n - j) % n : n - j - 1
      return { ...this.#vertex(i), curve: reverseCurve(this.#vertex((i + n - 1) % n).curve) }
    })
    return new Path(vertices, this.closed)
  }

  remove(ref: NodeRef): Path {
    if (this.nodeCount === 1) throw new RangeError("Cannot remove the last node.")
    const i = this.#index(ref),
      previous = (i + this.nodeCount - 1) % this.nodeCount
    const v = this.#vertex(previous),
      left = v.curve,
      right = this.#vertex(i).curve
    let curve: Cubic | null = null
    if (this.closed || (i > 0 && i < this.nodeCount - 1)) {
      if (left?.kind === "cubic" && right?.kind === "cubic")
        curve = { kind: "cubic", first: left.first, last: right.last }
      else if (left || right) throw new RangeError("Connect two lines or two cubics before removal.")
    }
    const vertices = this.#vertices.with(previous, { ...v, curve: copyCurve(curve) })
    vertices.splice(i, 1)
    return new Path(vertices, this.closed)
  }
}
