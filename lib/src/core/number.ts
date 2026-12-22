import { decimal } from "./decimal.js"
export { decimal }

export function length(value: unknown, precision: number): string {
  if (typeof value === "number") return decimal(value, precision)
  const match =
    typeof value === "string" && /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(mm|cm|in|pt|px|%)?$/.exec(value)
  if (!match) throw new TypeError("Invalid SVG length.")
  return decimal(Number(match[1]), precision) + (match[2] ?? "")
}

export function list(value: unknown, precision: number): { text: string; values: readonly number[] } {
  const values = Array.isArray(value) ? value.filter((v) => v != null && v !== false) : [value]
  const text = values
    .map((v) => {
      if (typeof v !== "string" && typeof v !== "number") throw new TypeError("Invalid SVG list.")
      return String(v)
    })
    .join(" ")
    .trim()
  const numbers: number[] = []
  const formatted = text
    .split(/(\s*,\s*|\s+)/)
    .map((part, i) => {
      if (i % 2) return part.includes(",") ? "," : " "
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(part)) throw new TypeError("Invalid SVG number list.")
      const number = Number(part)
      numbers.push(number)
      return decimal(number, precision)
    })
    .join("")
  return { text: formatted, values: Object.freeze(numbers) }
}
