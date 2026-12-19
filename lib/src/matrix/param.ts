import { Paper } from "../canvas/index.js";
import { decode, finite, list, name, object, oneOf, type Decoded, type Guard } from "../core/codec.js";

const custom = object({ width: finite, height: finite, unit: oneOf("mm", "cm", "in", "pt", "px"), name });
type PaperValue = keyof typeof Paper | Readonly<Decoded<typeof custom>>;
type Range = readonly [number, number];
type Numeric = Readonly<{ kind: "mm" | "deg" | "int" | "num"; default: number; range?: Range }>;
type Choice<T extends string> = Readonly<{ kind: "enum"; default: T; choices: readonly T[] }>;
type PaperParam = Readonly<{ kind: "paper"; default: PaperValue; choices?: readonly PaperValue[] }>;
export type Param = Numeric | Choice<string> | PaperParam | Readonly<{ kind: "bool"; default: boolean }>;
export type Schema = Readonly<Record<string, Param>>;
export type Values<S extends Schema> = Readonly<{ [K in keyof S]: S[K]["default"] }>;
export type Inputs<S extends Schema> = Readonly<{ [K in keyof S]: S[K] extends PaperParam ? Paper : S[K]["default"] }>;

function preset(value: string): value is keyof typeof Paper {
  return Object.prototype.propertyIsEnumerable.call(Paper, value);
}

function serialize(sheet: Paper): PaperValue {
  if (preset(sheet.name) && Paper[sheet.name] === sheet) return sheet.name;
  const value = { width: sheet.width, height: sheet.height, unit: sheet.unit, name: sheet.name };
  if (!isPaper(value, "paper")) throw new TypeError("Invalid Paper.");
  return Object.freeze(value);
}

function isPaper(value: unknown, path: string): value is PaperValue {
  return typeof value === "string" ? preset(value) : custom(value, path) && value.width > 0 && value.height > 0;
}

function same(a: PaperValue, b: PaperValue): boolean {
  if (typeof a === "string" || typeof b === "string") return a === b;
  return a.width === b.width && a.height === b.height && a.unit === b.unit && a.name === b.name;
}

function accepts(field: Param, value: unknown, path: string): boolean {
  switch (field.kind) {
    case "bool":
      return typeof value === "boolean";
    case "enum":
      return typeof value === "string" && field.choices.includes(value);
    case "paper":
      return isPaper(value, path) && (!field.choices || field.choices.some((choice) => same(choice, value)));
    default:
      return (
        finite(value, path) &&
        (field.kind !== "int" || Number.isSafeInteger(value)) &&
        (!field.range || (value >= field.range[0] && value <= field.range[1]))
      );
  }
}

function checked<T extends Param>(field: T): Readonly<T> {
  if (!accepts(field, field.default, field.kind)) throw new RangeError(`Invalid default for ${field.kind}.`);
  return Object.freeze(field);
}

function numeric(kind: Numeric["kind"]): (value: number, range?: Range) => Numeric {
  return (value, range) => {
    if (range && (range.length !== 2 || !range.every(Number.isFinite) || range[0] > range[1]))
      throw new RangeError("Invalid Param range.");
    return checked({ kind, default: value, ...(range && { range: Object.freeze([range[0], range[1]] as const) }) });
  };
}

export const param = Object.freeze({
  mm: numeric("mm"),
  deg: numeric("deg"),
  int: numeric("int"),
  num: numeric("num"),
  bool(value: boolean): Readonly<{ kind: "bool"; default: boolean }> {
    return checked({ kind: "bool", default: value });
  },
  enum<const T extends string>(value: NoInfer<T>, choices: readonly T[]): Choice<T> {
    if (!list(name)(choices, "enum") || new Set(choices).size !== choices.length)
      throw new TypeError("Expected distinct enum names.");
    return checked({ kind: "enum", default: value, choices: Object.freeze([...choices]) });
  },
  paper(value: Paper, choices?: readonly Paper[]): PaperParam {
    const sheets = choices?.map(serialize);
    if (
      sheets &&
      (!list(isPaper)(sheets, "paper") || new Set(sheets.map((sheet) => JSON.stringify(sheet))).size !== sheets.length)
    )
      throw new TypeError("Expected distinct Paper choices.");
    return checked({ kind: "paper", default: serialize(value), ...(sheets && { choices: Object.freeze(sheets) }) });
  },
});

export function parameters<S extends Schema>(schema: S, overrides?: unknown): Values<S>;
export function parameters(schema: Schema, overrides: unknown = {}): Values<Schema> {
  const entries = Object.entries(schema);
  const fields = entries.map(([key, field]) => {
    const guard: Guard<Param["default"]> = (value, path): value is Param["default"] => accepts(field, value, path);
    return [key, guard] as const;
  });
  const values = decode(object({}, Object.fromEntries(fields)), overrides, "params");
  return Object.freeze(
    Object.fromEntries(
      entries.map(([key, field]) => {
        const value = Object.hasOwn(values, key) && values[key] !== undefined ? values[key] : field.default;
        return [key, typeof value === "object" ? Object.freeze({ ...value }) : value];
      }),
    ),
  );
}

export function hydrate<S extends Schema>(schema: S, values: Values<S>): Inputs<S>;
export function hydrate(schema: Schema, values: Values<Schema>): Readonly<Record<string, Param["default"] | Paper>> {
  return Object.freeze(
    Object.fromEntries(
      Object.entries(values).map(([key, value]) => {
        if (schema[key]?.kind !== "paper") return [key, value];
        if (typeof value === "string" && preset(value)) return [key, Paper[value]];
        if (typeof value === "object") return [key, Paper(value)];
        throw new TypeError("Invalid Paper.");
      }),
    ),
  );
}
