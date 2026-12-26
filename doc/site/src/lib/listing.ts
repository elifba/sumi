import type { Token } from "./highlight"

type Format = "svgx" | "light" | "dark"
type ListingsData = {
  listings: Record<string, { svgx: number[]; light: number[]; dark: number[] }>
  tokens: Token[]
}

let cached: ListingsData | undefined
let pending: Promise<ListingsData> | undefined

function pick(data: ListingsData, name: string, format: Format): Token[] {
  return data.listings[name][format].map((index) => data.tokens[index]!)
}

export function peekListing(name: string, format: Format = "svgx"): Token[] | null {
  return cached ? pick(cached, name, format) : null
}

export async function listing(name: string, format: Format = "svgx"): Promise<Token[]> {
  if (cached) return pick(cached, name, format)
  pending ??= import("./listings.json").then((mod) => {
    cached = (mod as unknown as { default: ListingsData }).default ?? (mod as unknown as ListingsData)
    return cached
  })
  return pick(await pending, name, format)
}
