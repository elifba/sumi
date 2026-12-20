export function decimal(value: number, precision: number): string {
  if (!Number.isFinite(value)) throw new RangeError("Expected a finite number.")
  const raw = String(value)
  const dot = raw.indexOf(".")
  if (!raw.includes("e") && (dot < 0 || raw.length - dot - 1 <= precision)) return raw
  const [digits = "", exponent = "0"] = (value < 0 ? raw.slice(1) : raw).split("e")
  const [whole = "", fraction = ""] = digits.split(".")
  const scale = precision + Number(exponent) - fraction.length
  let amount = BigInt(whole + fraction)
  if (scale >= 0) amount *= 10n ** BigInt(scale)
  else {
    const divisor = 10n ** BigInt(-scale)
    amount = (amount + divisor / 2n) / divisor
  }
  if (amount === 0n) return "0"
  const text = amount.toString().padStart(precision + 1, "0")
  const sign = value < 0 ? "-" : ""
  return sign + (precision ? (text.slice(0, -precision) + "." + text.slice(-precision)).replace(/\.?0+$/, "") : text)
}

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
