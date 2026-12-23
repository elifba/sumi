import { decimal } from "./number.js"

type Point = { x: number; y: number }
type Curve =
  | { kind: "bezier"; first: Point; last: Point }
  | { kind: "arc"; rx: number; ry: number; angle: number; large: boolean; sweep: boolean }
type Command = "L" | "H" | "V" | "C" | "S" | "Q" | "T" | "A" | "Z"
type Segment = { command: Command; from: Point; to: Point; curve?: Curve; quadratic?: Point; start?: true }
function drawingCommand(value: string): value is Command {
  return /^[LHVCSQTAZ]$/.test(value)
}
export type PathData = Readonly<{
  text: string
  segments: readonly Segment[]
  closed: boolean
  moves: readonly { point: Point; index: number }[]
}>

export function parsePath(value: unknown, precision: number): PathData {
  if (typeof value !== "string") throw new TypeError("Expected SVG path data.")
  const tokens = value.match(/[MmLlHhVvCcSsQqTtAaZz]|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[^\s]/g) ?? []
  if (!/^[Mm]$/.test(tokens[0] ?? "")) throw new TypeError("Start a path with a move.")
  let index = 0,
    x = 0,
    y = 0,
    startX = 0,
    startY = 0,
    command = "",
    start = true,
    open = false,
    closed = true
  const output: string[] = []
  const segments: Segment[] = []
  const moves: { point: Point; index: number }[] = []
  let cubic: Point | undefined, quadratic: Point | undefined
  function operand(flag = false): number {
    let token = tokens[index++]
    if (token === ",") {
      if (!Number.isFinite(Number(tokens[index - 2]))) throw new TypeError("Misplaced path separator.")
      token = tokens[index++]
    }
    if (flag) {
      if (!token || !/^[01]/.test(token)) throw new TypeError("Invalid arc flag.")
      if (token.length > 1) tokens[--index] = token.slice(1)
      token = token.slice(0, 1)
    }
    const n = Number(token)
    output.push(decimal(n, precision))
    return n
  }
  while (index < tokens.length) {
    const token = tokens[index]
    if (token && /^[MmLlHhVvCcSsQqTtAaZz]$/.test(token)) {
      command = token
      output.push(command)
      index++
    }
    if (!command) throw new TypeError("Missing path command.")
    const kind = command.toUpperCase()
    const relative = kind !== command
    const from = { x, y }
    if (kind !== "M" && start && moves.at(-1)?.index !== segments.length)
      moves.push({ point: from, index: segments.length })
    const previousCubic: Point | undefined = cubic
    const previousQuadratic: Point | undefined = quadratic
    cubic = quadratic = undefined
    if (kind === "Z") {
      segments.push({ command: kind, from, to: { x: startX, y: startY }, ...(start && { start }) })
      start = true
      x = startX
      y = startY
      open = false
      command = ""
      continue
    }
    const point = () => ({ x: operand() + (relative ? x : 0), y: operand() + (relative ? y : 0) })
    const reflect = (control?: Point) => (control ? { x: 2 * x - control.x, y: 2 * y - control.y } : from)
    let curve: Curve | undefined
    if (kind === "C" || kind === "S") {
      const first = kind === "S" ? reflect(previousCubic) : point()
      cubic = point()
      curve = { kind: "bezier", first, last: cubic }
    } else if (kind === "Q" || kind === "T") {
      quadratic = kind === "T" ? reflect(previousQuadratic) : point()
    } else if (kind === "A") {
      const rx = operand(),
        ry = operand(),
        angle = operand(),
        large = Boolean(operand(true)),
        sweep = Boolean(operand(true))
      if (rx < 0 || ry < 0) throw new RangeError("Negative arc radius.")
      if (rx && ry) curve = { kind: "arc", rx, ry, angle, large, sweep }
    }
    const nextX = kind === "V" ? x : operand() + (relative ? x : 0)
    const nextY = kind === "H" ? y : operand() + (relative ? y : 0)
    if (!Number.isFinite(nextX) || !Number.isFinite(nextY)) throw new RangeError("Invalid path coordinate.")
    if (kind === "M") {
      moves.push({ point: { x: nextX, y: nextY }, index: segments.length })
      if (open) closed = false
      startX = nextX
      startY = nextY
      start = true
      command = relative ? "l" : "L"
    } else {
      const to = { x: nextX, y: nextY }
      if (quadratic) {
        const { x: cx, y: cy } = quadratic
        const control = (p: Point) => ({ x: p.x + ((cx - p.x) * 2) / 3, y: p.y + ((cy - p.y) * 2) / 3 })
        curve = { kind: "bezier", first: control(from), last: control(to) }
      }
      if (
        curve?.kind === "bezier" &&
        ![curve.first.x, curve.first.y, curve.last.x, curve.last.y].every(Number.isFinite)
      )
        throw new RangeError("Invalid curve coordinate.")
      if (curve?.kind !== "arc" || x !== nextX || y !== nextY) {
        if (!drawingCommand(kind)) throw new TypeError("Invalid path command.")
        segments.push({
          command: kind,
          from,
          to,
          ...(start && { start }),
          ...(curve && { curve }),
          ...(quadratic && { quadratic }),
        })
        start = false
      }
    }
    x = nextX
    y = nextY
    open = true
  }
  return { text: output.join(" "), segments, moves, closed: closed && !open }
}
