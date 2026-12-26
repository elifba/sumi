import { canonical } from "../core/codec.js"
import type { Patch } from "./check.js"

type Edit = { variantId: string | undefined; patch: Patch }
export function combine(ids: readonly string[], edits: readonly Edit[], shared: boolean) {
  const values = new Map<string, string>()
  const known = new Set(ids)
  const patches = new Map<string, Patch>()
  const common: Record<string, NonNullable<Patch["params"]>[string]> = Object.create(null)
  function assign(id: string, patch: Patch) {
    function put(key: string[], value: string) {
      const field = JSON.stringify([id, ...key])
      if (values.has(field) && values.get(field) !== value)
        throw new Error("Conflicting writes to " + key.join(".") + ".")
      values.set(field, value)
    }
    const previous = patches.get(id)
    const merged = { ...previous }
    if (patch.params) {
      for (const [key, value] of Object.entries(patch.params)) put(["params", key], canonical(value))
      merged.params = { ...previous?.params, ...patch.params }
    }
    if (patch.profile !== undefined) {
      put(["profile"], canonical(patch.profile))
      merged.profile = patch.profile
    }
    if (patch.style) {
      for (const [key, value] of Object.entries(patch.style)) put(["style", key], canonical(value))
      merged.style = { ...previous?.style, ...patch.style }
    }
    if (patch.rules) {
      const rules = { ...previous?.rules }
      for (const [selector, block] of Object.entries(patch.rules)) {
        for (const [property, value] of Object.entries(block)) put(["rules", selector, property], canonical(value))
        rules[selector] = { ...rules[selector], ...block }
      }
      merged.rules = rules
    }
    patches.set(id, merged)
  }

  for (const { variantId, patch } of edits) {
    const { params, ...local } = patch
    if (shared && params) {
      for (const [key, value] of Object.entries(params)) {
        const previous = common[key]
        if (previous !== undefined && canonical(previous) !== canonical(value))
          throw new Error("Conflicting writes to params." + key + ".")
        common[key] = value
      }
    }
    if (!Object.keys(local).length && (shared || !params)) continue
    if (variantId === undefined || !known.has(variantId)) throw new Error("A local patch needs one target cell.")
    assign(variantId, shared ? local : patch)
  }
  if (Object.keys(common).length) for (const id of ids) patches.set(id, { ...patches.get(id), params: common })
  return patches
}
