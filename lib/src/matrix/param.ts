import { Paper } from "../canvas/index.js";
import { decode, finite, list, name, object, type Decoded, type Guard } from "../core/codec.js";
import { customPaper } from "./schema.js";

type PaperValue = keyof typeof Paper | Readonly<Decoded<typeof customPaper>>;
type Range = readonly [number, number];
export type Numeric = Readonly<{ kind: "mm" | "deg" | "int" | "num"; default: number; range?: Range; step?: number }>;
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
  return typeof value === "string" ? preset(value) : customPaper(value, path);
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

export function clamp(value: number, field: Numeric): number {
  if (!Number.isFinite(value)) throw new RangeError("Invalid Handle result.");
  const [lo, hi] = field.range ?? [-Infinity, Infinity];
  return Math.min(hi, Math.max(lo, value));
}

export function snap(value: number, field: Numeric): number {
  const x = clamp(value, field);
  const step = field.step ?? (field.kind === "int" ? 1 : undefined);
  if (!step) return x;
  const [lo, hi] = field.range ?? [-Infinity, Infinity];
  const base = field.range ? (field.kind === "int" ? Math.ceil(lo) : lo) : 0;
  const span = (hi - base) / step;
  const offset = (x - base) / step;
  // Decimal steps can put a half-step one or two floating-point units below the tie.
  const tolerance = Math.min(1e-10, 2 * Number.EPSILON * Math.max(1, Math.abs(offset)));
  const nearest = Math.round(offset + tolerance);
  const index = Math.min(Math.floor(span + Number.EPSILON * span), nearest);
  return clamp(base + index * step, field);
}

export function isNumeric(field: Param | undefined): field is Numeric {
  return field?.kind === "int" || field?.kind === "deg" || field?.kind === "mm" || field?.kind === "num";
}

function numeric(kind: Numeric["kind"]): (value: number, range?: Range, step?: number) => Numeric {
  return (value, range, step) => {
    if (range && (range.length !== 2 || !range.every(Number.isFinite) || range[0] > range[1]))
      throw new RangeError("Invalid Param range.");
    if (step !== undefined && (!Number.isFinite(step) || step <= 0 || (kind === "int" && !Number.isSafeInteger(step))))
      throw new RangeError("Invalid Param step.");
    return checked({
      kind,
      default: value,
      ...(range && { range: Object.freeze([range[0], range[1]] as const) }),
      ...(step !== undefined && { step }),
    });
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
