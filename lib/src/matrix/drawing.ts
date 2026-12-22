import type { Unit } from "../canvas/index.js"
import { edits, references, type Appearance, type References, type Edits } from "./appearance.js"
import { validateProfile, withStyles, type Profile, type Rules, type Document } from "../core/index.js"
import { hydrate, parameters, type Schema, type Inputs, type Values } from "./param.js"
import { context, type RenderContext } from "./handle.js"
import type { SceneCheck } from "./check.js"
import { name } from "../core/codec.js"

export type Render<S extends Schema> = (values: Inputs<S>, context: RenderContext<S>) => Document

type Definition<S extends Schema> = {
  params: S
  checks?: readonly SceneCheck<Values<NoInfer<S>>>[]
  style?: Rules
  profiles?: Readonly<Record<string, Profile>>
  exclude?: (values: Values<NoInfer<S>>) => boolean
  render: Render<S>
}

type Settings<A extends Appearance> = { profile?: string; style?: Edits<A> }
export type Drawing<S extends Schema = Schema, A extends Appearance = Appearance> = ((
  params?: Partial<Values<S>>,
  options?: Settings<A>,
) => Document) &
  Readonly<{
    style: A
    params: S
    exclude?(values: Values<S>): boolean
    checks: readonly SceneCheck<Values<S>>[]
    profiles: Readonly<Record<string, Profile | Edits<A>>>
  }>
const definitions = new WeakSet<object>()
export function isParametric(value: unknown): value is Drawing {
  return typeof value === "function" && definitions.has(value)
}

export function withOverrides(document: Document, style: Profile): Document {
  const sorted = Object.entries(style).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return sorted.length ? withStyles(document, undefined, Object.fromEntries(sorted)) : document
}

export function drawing<S extends Schema>({
  params,
  checks = [],
  style,
  profiles = {},
  exclude,
  render,
}: Definition<S>): Drawing<S> {
  for (const block of Object.values(profiles)) validateProfile(block)
  return define<S, Appearance>(
    params,
    {},
    checks,
    profiles,
    "mm",
    (values, _, tools, profile) =>
      withStyles(render(values, tools), style, profile === undefined ? undefined : profiles[profile]),
    exclude,
  )
}
export function define<S extends Schema, A extends Appearance>(
  params: S,
  appearance: A,
  checks: readonly SceneCheck<Values<S>>[],
  profiles: Readonly<Record<string, Profile | Edits<A>>>,
  unit: Unit,
  body: (p: Inputs<S>, s: References<A>, tools: RenderContext<S>, profile?: string) => Document,
  exclude?: (values: Values<S>) => boolean,
): Drawing<S, A> {
  const ids = new Set<string>()
  const local = checks.map((check) => {
    if (
      check.scope !== "scene" ||
      !name(check.id, "id") ||
      !name(check.title, "title") ||
      typeof check.run !== "function" ||
      ids.has(check.id)
    )
      throw new TypeError("Expected distinct scene Checks.")
    ids.add(check.id)
    return Object.freeze({ ...check })
  })
  const fields = Object.freeze({ ...params })
  const style = Object.freeze({ ...appearance })
  const presets = Object.freeze({ ...profiles })
  function draw(overrides: Partial<Values<S>> = {}, options: Settings<A> = {}): Document {
    const { profile } = options
    if (profile !== undefined && !Object.hasOwn(presets, profile)) throw new TypeError(`Unknown Profile ${profile}.`)
    const values = parameters(fields, overrides)
    if (exclude?.(values)) throw new TypeError("Excluded Drawing inputs.")
    const selected = profile !== undefined && Object.keys(style).length ? presets[profile] : {}
    const refs = references(style, edits(style, { ...selected, ...options.style }), unit)
    const tools = context<S>(fields, values, (patch) => build(Object.freeze({ ...values, ...patch })))
    function build(current: Values<S>): Document {
      return body(hydrate(fields, current, unit), refs, tools, profile)
    }
    return build(values)
  }
  const result = Object.freeze(
    Object.assign(draw, {
      ...(exclude && { exclude }),
      params: fields,
      style,
      profiles: presets,
      checks: Object.freeze(local),
    }),
  )
  definitions.add(result)
  return result
}
