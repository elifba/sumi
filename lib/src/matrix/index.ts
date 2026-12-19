import { validateProfile, withStyles, type Profile, type Rules, type Document } from "../core/index.js";

type Kind = "mm" | "deg" | "int" | "num";
type Range = readonly [number, number];
export type Param = Readonly<{ kind: Kind; default: number; range?: Range }>;
type Schema = Readonly<Record<string, Param>>;
type Values<S extends Schema> = Readonly<{ [K in keyof S]: number }>;
type Definition<S extends Schema> = {
  params: S;
  style?: Rules;
  profiles?: Readonly<Record<string, Profile>>;
  render: (values: Values<S>) => Document;
};

function validate(schema: Param, value: number, name: string): number {
  if (
    !Number.isFinite(value) ||
    (schema.kind === "int" && !Number.isSafeInteger(value)) ||
    (schema.range && (value < schema.range[0] || value > schema.range[1]))
  )
    throw new RangeError(`Invalid value for ${name}.`);
  return value;
}

function numeric(kind: Kind): (value: number, range?: Range) => Param {
  return (value, range) => {
    if (range && (range.length !== 2 || !range.every(Number.isFinite) || range[0] > range[1]))
      throw new RangeError("Invalid Param range.");
    const schema = Object.freeze({
      kind,
      default: value,
      ...(range && { range: Object.freeze([range[0], range[1]] as const) }),
    });
    validate(schema, value, kind);
    return schema;
  };
}

export const param = Object.freeze({
  mm: numeric("mm"),
  deg: numeric("deg"),
  int: numeric("int"),
  num: numeric("num"),
});

export type Drawing<S extends Schema = Schema> = Readonly<{
  params: S;
  profiles: Readonly<Record<string, Profile>>;
  render: (params?: Partial<Values<S>>, profile?: string) => Document;
}>;
const definitions = new WeakSet<object>();
export function isParametric(value: unknown): value is Drawing {
  return value !== null && typeof value === "object" && definitions.has(value);
}

export function parameters<S extends Schema>(schema: S, overrides?: Partial<Values<S>>): Values<S>;
export function parameters(
  schema: Schema,
  overrides: Readonly<Record<string, number | undefined>> = {},
): Readonly<Record<string, number>> {
  for (const key of Object.keys(overrides)) {
    if (!Object.hasOwn(schema, key)) throw new TypeError(`Unknown Param ${key}.`);
  }
  return Object.freeze(
    Object.fromEntries(
      Object.entries(schema).map(([name, field]) => [
        name,
        validate(field, Object.hasOwn(overrides, name) ? (overrides[name] ?? NaN) : field.default, name),
      ]),
    ),
  );
}

export function drawing<S extends Schema>({ params, style, profiles = {}, render }: Definition<S>): Drawing<S> {
  for (const profile of Object.values(profiles)) validateProfile(profile);
  const fields = Object.freeze({ ...params });
  const result: Drawing<S> = Object.freeze({
    params: fields,
    profiles: Object.freeze({ ...profiles }),
    render(overrides: Partial<Values<S>> = {}, profile?: string) {
      if (profile !== undefined && !Object.hasOwn(profiles, profile))
        throw new TypeError(`Unknown Profile ${profile}.`);
      const values = parameters(fields, overrides);
      return withStyles(render(values), style, profile === undefined ? undefined : profiles[profile]);
    },
  });
  definitions.add(result);
  return result;
}
