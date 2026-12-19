import { validateProfile, withStyles, type Profile, type Rules, type Document } from "../core/index.js";
import { hydrate, parameters, type Schema, type Inputs, type Values } from "./param.js";
import { context, type RenderContext } from "./handle.js";
import type { SceneCheck } from "./check.js";
import { name } from "../core/codec.js";

export type Render<S extends Schema> = (values: Inputs<S>, context: RenderContext<S>) => Document;

type Definition<S extends Schema> = {
  params: S;
  checks?: readonly SceneCheck<Values<NoInfer<S>>>[];
  style?: Rules;
  profiles?: Readonly<Record<string, Profile>>;
  render: Render<S>;
};

export type Drawing<S extends Schema = Schema> = Readonly<{
  params: S;
  checks: readonly SceneCheck<Values<S>>[];
  profiles: Readonly<Record<string, Profile>>;
  render: (params?: Partial<Values<S>>, profile?: string) => Document;
}>;
const definitions = new WeakSet<object>();
export function isParametric(value: unknown): value is Drawing {
  return value !== null && typeof value === "object" && definitions.has(value);
}

export function withOverrides(document: Document, style: Profile): Document {
  const sorted = Object.entries(style).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return sorted.length ? withStyles(document, undefined, Object.fromEntries(sorted)) : document;
}

export function drawing<S extends Schema>({
  params,
  checks = [],
  style,
  profiles = {},
  render,
}: Definition<S>): Drawing<S> {
  const ids = new Set<string>();
  const local = checks.map((check) => {
    if (
      check.scope !== "scene" ||
      !name(check.id, "id") ||
      !name(check.title, "title") ||
      typeof check.run !== "function" ||
      ids.has(check.id)
    )
      throw new TypeError("Expected distinct scene Checks.");
    ids.add(check.id);
    return Object.freeze({ ...check });
  });
  for (const profile of Object.values(profiles)) validateProfile(profile);
  const fields = Object.freeze({ ...params });
  const result: Drawing<S> = Object.freeze({
    params: fields,
    checks: Object.freeze(local),
    profiles: Object.freeze({ ...profiles }),
    render(overrides: Partial<Values<S>> = {}, profile?: string) {
      if (profile !== undefined && !Object.hasOwn(profiles, profile))
        throw new TypeError(`Unknown Profile ${profile}.`);
      const values = parameters(fields, overrides);
      const inputs = hydrate(fields, values);
      const tools = context<S>(fields, values, (patch) => build(Object.freeze({ ...inputs, ...patch })));
      function build(current: Inputs<S>): Document {
        return withStyles(render(current, tools), style, profile === undefined ? undefined : profiles[profile]);
      }
      return build(inputs);
    },
  });
  definitions.add(result);
  return result;
}
