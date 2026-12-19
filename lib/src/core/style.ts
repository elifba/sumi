import { decimal, list } from "./number.js";
import type { VNode } from "./vnode.js";

type Paint = Readonly<{
  fill: string;
  stroke: string;
  fillOpacity: number;
  strokeOpacity: number;
  strokeWidth: number;
  strokeLinecap: "butt" | "round" | "square";
  strokeLinejoin: "miter" | "round" | "bevel";
  dash: "solid" | "dashed" | "dotted" | readonly number[];
  opacity: number;
  visible: boolean;
}>;
export type Rules = Readonly<Record<string, Partial<Paint>>>;
export type Rule = Readonly<{ selector: string; declarations: Readonly<Record<string, string>> }>;
const properties = {
  fill: "fill",
  stroke: "stroke",
  fillOpacity: "fill-opacity",
  strokeOpacity: "stroke-opacity",
  strokeWidth: "stroke-width",
  strokeLinecap: "stroke-linecap",
  strokeLinejoin: "stroke-linejoin",
  dash: "stroke-dasharray",
  opacity: "opacity",
  visible: "display",
} satisfies Record<keyof Paint, string>;

export function Style({ rules }: { rules: Rules }): VNode {
  const blocks = Object.entries(rules).map(([selector, props]) => {
    const copy = { ...props };
    if (Array.isArray(props.dash)) Object.assign(copy, { dash: Object.freeze([...props.dash]) });
    return [selector, Object.freeze(copy)];
  });
  return Object.freeze({ kind: "style", attrs: Object.freeze(Object.fromEntries(blocks)) });
}

export function paint(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^(?:[a-zA-Z]+|#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|(?:rgb|rgba|hsl|hsla)\([0-9.%, +\-/]+\))$/i.test(value)
  )
    throw new TypeError("Invalid static paint.");
  return value;
}

function css(key: string, value: unknown, precision: number): string {
  switch (key) {
    case "visible":
      if (typeof value === "boolean") return value ? "inline" : "none";
      break;
    case "strokeLinecap":
      if (value === "butt" || value === "round" || value === "square") return value;
      break;
    case "strokeLinejoin":
      if (value === "miter" || value === "round" || value === "bevel") return value;
      break;
    case "fill":
    case "stroke":
      return paint(value);
    case "dash":
      if (value === "solid") return "none";
      if (value === "dotted") return "1 2";
      if (value === "dashed") return "4 2";
      if (Array.isArray(value) && value.every((n) => Number.isFinite(n) && n >= 0) && value.some((n) => n > 0))
        return list(value, precision);
      break;
    default:
      if (typeof value === "number" && value >= 0 && (key === "strokeWidth" || value <= 1))
        return decimal(value, precision);
  }
  throw new TypeError(`Invalid ${key} value.`);
}

export function declarations(block: Partial<Paint>, precision: number): Record<string, string> {
  const names: Readonly<Record<string, string>> = properties;
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(block)) {
    const name = names[key];
    if (!Object.hasOwn(names, key) || !name) throw new TypeError(`Unknown style property ${key}.`);
    result[name] = css(key, value, precision);
  }
  return result;
}
