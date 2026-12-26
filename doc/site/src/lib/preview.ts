export type Pair = { light: string; dark: string }

export function originals(name: string): Pair {
  const base = "/examples/" + name
  return { light: base + ".svg", dark: base + ".dark.svg" }
}
