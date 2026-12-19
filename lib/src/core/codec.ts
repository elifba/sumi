export type Guard<T> = (value: unknown, path: string) => value is T;
export type Decoded<C> = C extends Guard<infer T> ? T : never;

export function decode<T>(check: Guard<T>, value: unknown, path = "$"): T {
  if (!check(value, path)) throw new TypeError("Invalid value at " + path + ".");
  return value;
}

export const text: Guard<string> = (value): value is string => typeof value === "string";
export const name: Guard<string> = (value): value is string => typeof value === "string" && value.trim().length > 0;
export const digest: Guard<string> = (value): value is string =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
export const finite: Guard<number> = (value): value is number => typeof value === "number" && Number.isFinite(value);
export const flag: Guard<boolean> = (value): value is boolean => typeof value === "boolean";
export const index: Guard<number> = (value): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function oneOf<const T extends readonly (string | boolean)[]>(...choices: T): Guard<T[number]> {
  return (value): value is T[number] => choices.some((choice) => value === choice);
}

export function nullable<T>(check: Guard<T>): Guard<T | null> {
  return (value, path): value is T | null => value === null || check(value, path);
}

export function list<T>(check: Guard<T>, size?: number): Guard<readonly T[]> {
  return (value, path): value is readonly T[] => {
    if (
      !Array.isArray(value) ||
      (size !== undefined && value.length !== size) ||
      Reflect.ownKeys(value).length !== value.length + 1
    )
      return false;
    for (let i = 0; i < value.length; i++) {
      const property = Object.getOwnPropertyDescriptor(value, i);
      if (!property?.enumerable || !("value" in property)) return false;
      decode(check, property.value, path + "[" + i + "]");
    }
    return true;
  };
}

function record(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

type Fields = Readonly<Record<string, Guard<unknown>>>;
export function tagged<T extends Fields>(key: string, variants: T): Guard<Decoded<T[keyof T]>> {
  return (value, path): value is Decoded<T[keyof T]> => {
    if (!record(value)) return false;
    const tag: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
    if (typeof tag !== "string" || !Object.hasOwn(variants, tag)) return false;
    return variants[tag]?.(value, path) ?? false;
  };
}

export function dictionary<T>(check: Guard<T>): Guard<Readonly<Record<string, T>>> {
  return (value, path): value is Readonly<Record<string, T>> => {
    if (!record(value)) return false;
    for (const key of Reflect.ownKeys(value)) {
      const property = Object.getOwnPropertyDescriptor(value, key);
      if (!name(key, path) || !property?.enumerable || !("value" in property)) return false;
      decode(check, property.value, path + "." + key);
    }
    return true;
  };
}

type Values<T extends Fields> = { [K in keyof T]: Decoded<T[K]> };
export function object<R extends Fields, O extends Fields = Record<never, never>>(
  required: R,
  optional?: O,
): Guard<Values<R> & Partial<Values<O>>> {
  const keys = Object.keys(required);
  const fields: Fields = { ...required, ...optional };
  return (value, path): value is Values<R> & Partial<Values<O>> => {
    if (!record(value)) return false;
    for (const key of keys) {
      if (!Object.hasOwn(value, key)) throw new TypeError("Missing field " + path + "." + key + ".");
    }
    for (const key of Reflect.ownKeys(value)) {
      const property = Object.getOwnPropertyDescriptor(value, key);
      if (typeof key !== "string" || !property?.enumerable || !("value" in property)) return false;
      const check = fields[key];
      if (!Object.hasOwn(fields, key) || !check) throw new TypeError("Unknown field " + path + "." + key + ".");
      decode(check, property.value, path + "." + key);
    }
    return true;
  };
}

export type JSONValue = string | number | boolean | null | readonly JSONValue[] | { readonly [key: string]: JSONValue };

export function canonical(value: JSONValue): string {
  if (typeof value === "number" && !Number.isFinite(value)) throw new TypeError("Expected a finite number.");
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const pairs = Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return "{" + pairs.map(([key, item]) => JSON.stringify(key) + ":" + canonical(item)).join(",") + "}";
}
