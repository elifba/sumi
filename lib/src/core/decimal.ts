export function decimal(value: number, precision: number): string {
  if (!Number.isInteger(precision) || precision < 0 || precision > 100)
    throw new RangeError("Precision must be an integer from 0 to 100.")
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
