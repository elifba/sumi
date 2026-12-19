import { validateProfile, withStyles, type Profile, type Rules, type Document } from "../core/index.js";
import { hydrate, parameters, type Schema, type Inputs, type Values } from "./param.js";
export { param, parameters, type Param } from "./param.js";
export { decodeVariant, decodeProvenance, type Variant, type Provenance } from "./schema.js";

type Definition<S extends Schema> = {
  params: S;
  style?: Rules;
  profiles?: Readonly<Record<string, Profile>>;
  render: (values: Inputs<S>) => Document;
};

export type Drawing<S extends Schema = Schema> = Readonly<{
  params: S;
  profiles: Readonly<Record<string, Profile>>;
  render: (params?: Partial<Values<S>>, profile?: string) => Document;
}>;
const definitions = new WeakSet<object>();
export function isParametric(value: unknown): value is Drawing {
  return value !== null && typeof value === "object" && definitions.has(value);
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
      return withStyles(render(hydrate(fields, values)), style, profile === undefined ? undefined : profiles[profile]);
    },
  });
  definitions.add(result);
  return result;
}
