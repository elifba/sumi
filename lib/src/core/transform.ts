import { list } from "./number.js";

const arities: Record<string, number[]> = {
  translate: [1, 2],
  scale: [1, 2],
  rotate: [1, 3],
  skewX: [1],
  skewY: [1],
  matrix: [6],
};
export type Transform = Readonly<{ name: string; values: readonly number[] }>;

export function transforms(value: unknown, precision: number): { text: string; operations: Transform[] } {
  if (typeof value !== "string") throw new TypeError("Expected an SVG transform.");
  const operations: Transform[] = [];
  const parts: string[] = [];
  const pattern = /([a-zA-Z]+)\s*\(([^()]*)\)/gy;
  const separator = /(?:\s+,\s*|\s+|,\s*)/gy;
  const input = value.trim();
  let index = 0;
  for (;;) {
    pattern.lastIndex = index;
    const match = pattern.exec(input);
    if (!match?.[1] || !match[2] || !Object.hasOwn(arities, match[1])) throw new TypeError("Invalid SVG transform.");
    const name = match[1],
      args = match[2].trim();
    const text = list(args, precision);
    const values = args.split(/[\s,]+/).map(Number);
    if (!arities[name]?.includes(values.length)) throw new TypeError(`Invalid ${name} arguments.`);
    parts.push(name + "(" + text + ")");
    operations.push({ name, values });
    if (pattern.lastIndex === input.length) break;
    separator.lastIndex = pattern.lastIndex;
    if (!separator.test(input)) throw new TypeError("Invalid SVG transform separator.");
    index = separator.lastIndex;
  }
  return { text: parts.join(" "), operations };
}
