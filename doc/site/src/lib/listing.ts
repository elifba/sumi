import data from "./listings.json"
import type { Token } from "./highlight"

const listings: Record<string, { svgx: number[]; light: number[]; dark: number[] }> = data.listings

export function listing(name: string, format: "svgx" | "light" | "dark" = "svgx"): Token[] {
  return listings[name][format].map((index) => data.tokens[index])
}
