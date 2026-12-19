import { decimal } from "./number.js";

type Segment = readonly [number, number, number, number];
export type PathData = Readonly<{ text: string; segments: readonly Segment[]; closed: boolean }>;

// shortcut: accept straight subpaths until curve evaluation is available in geometry.
export function parsePath(value: unknown, precision: number): PathData {
  if (typeof value !== "string") throw new TypeError("Expected SVG path data.");
  const tokens = value.match(/[MmLlHhVvZz]|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[^\s]/g) ?? [];
  if (!/^[Mm]$/.test(tokens[0] ?? "")) throw new TypeError("Start a path with a move.");
  let index = 0,
    x = 0,
    y = 0,
    startX = 0,
    startY = 0,
    command = "",
    open = false,
    closed = true;
  const output: string[] = [];
  const segments: Segment[] = [];
  function operand(): number {
    let token = tokens[index++];
    if (token === ",") {
      if (!Number.isFinite(Number(tokens[index - 2]))) throw new TypeError("Misplaced path separator.");
      token = tokens[index++];
    }
    const n = Number(token);
    output.push(decimal(n, precision));
    return n;
  }
  while (index < tokens.length) {
    const token = tokens[index];
    if (token && /^[MmLlHhVvZz]$/.test(token)) {
      command = token;
      output.push(command);
      index++;
    }
    if (!command) throw new TypeError("Missing path command.");
    const kind = command.toUpperCase();
    const relative = kind !== command;
    if (kind === "Z") {
      segments.push([x, y, startX, startY]);
      x = startX;
      y = startY;
      open = false;
      command = "";
      continue;
    }
    const nextX = kind === "V" ? x : operand() + (relative ? x : 0);
    const nextY = kind === "H" ? y : operand() + (relative ? y : 0);
    if (!Number.isFinite(nextX) || !Number.isFinite(nextY)) throw new RangeError("Invalid path coordinate.");
    if (kind === "M") {
      if (open) closed = false;
      startX = nextX;
      startY = nextY;
      command = relative ? "l" : "L";
    } else segments.push([x, y, nextX, nextY]);
    x = nextX;
    y = nextY;
    open = true;
  }
  return { text: output.join(" "), segments, closed: closed && !open };
}
