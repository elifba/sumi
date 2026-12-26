import { list } from "./number.js"

const arities: Record<string, number[]> = {
  translate: [1, 2],
  scale: [1, 2],
  rotate: [1, 3],
  skewX: [1],
  skewY: [1],
  matrix: [6],
}
export type TransformMatrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number]
export type Transform = Readonly<{ name: string; values: readonly number[] }>

export function transforms(value: unknown, precision: number): { text: string; operations: Transform[] } {
  if (typeof value !== "string") throw new TypeError("Expected an SVG transform.")
  const operations: Transform[] = []
  const parts: string[] = []
  const pattern = /([a-zA-Z]+)\s*\(([^()]*)\)/gy
  const separator = /(?:\s+,\s*|\s+|,\s*)/gy
  const input = value.trim()
  let index = 0
  for (;;) {
    pattern.lastIndex = index
    const match = pattern.exec(input)
    if (!match?.[1] || !match[2] || !Object.hasOwn(arities, match[1])) throw new TypeError("Invalid SVG transform.")
    const name = match[1],
      args = match[2].trim()
    const { text, values } = list(args, precision)
    if (!arities[name]?.includes(values.length)) throw new TypeError(`Invalid ${name} arguments.`)
    parts.push(name + "(" + text + ")")
    operations.push({ name, values })
    if (pattern.lastIndex === input.length) break
    separator.lastIndex = pattern.lastIndex
    if (!separator.test(input)) throw new TypeError("Invalid SVG transform separator.")
    index = separator.lastIndex
  }
  return { text: parts.join(" "), operations }
}

type Position = { readonly x: number; readonly y: number }
type Target = Position | (Position & { width: number; height: number })
function center(p: Target): Position {
  return "width" in p ? { x: p.x + p.width / 2, y: p.y + p.height / 2 } : p
}

export class TransformList {
  readonly #text: string
  constructor(text: string) {
    this.#text = text
    Object.freeze(this.Translate)
    Object.freeze(this.Scale)
    Object.freeze(this.Rotate)
    Object.freeze(this.Align)
    Object.freeze(this)
  }
  toString(): string {
    return this.#text
  }
  #append(name: string, ...values: number[]): TransformList {
    if (!values.every(Number.isFinite)) throw new RangeError("Expected finite transform values.")
    return new TransformList((this.#text ? this.#text + " " : "") + name + "(" + values.join(" ") + ")")
  }
  readonly Translate = Object.assign((x: number, y = 0) => this.#append("translate", x, y), {
    X: (x: number) => this.Translate(x, 0),
    Y: (y: number) => this.Translate(0, y),
  })
  readonly Scale = Object.assign((x: number, y = x) => this.#append("scale", x, y), {
    X: (x: number) => this.Scale(x, 1),
    Y: (y: number) => this.Scale(1, y),
  })
  readonly Rotate = (angle: number, pivot?: Position): TransformList =>
    pivot ? this.#append("rotate", angle, pivot.x, pivot.y) : this.#append("rotate", angle)
  readonly Flip = Object.freeze({
    X: (x?: number) => (x === undefined ? this.Scale(-1, 1) : this.Translate(2 * x, 0).Scale(-1, 1)),
    Y: (y?: number) => (y === undefined ? this.Scale(1, -1) : this.Translate(0, 2 * y).Scale(1, -1)),
  })
  readonly Skew = Object.freeze({
    X: (angle: number) => this.#append("skewX", angle),
    Y: (angle: number) => this.#append("skewY", angle),
  })
  readonly Align = (from: Target, to: Target): TransformList => {
    const a = center(from),
      b = center(to)
    return this.Translate(b.x - a.x, b.y - a.y)
  }
}
export const { Translate, Scale, Rotate, Flip, Skew, Align } = new TransformList("")
