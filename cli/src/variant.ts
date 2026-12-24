import { decodeVariant, type Provenance, type Variant } from "@elifba/sumi/matrix"
import { realpathSync } from "node:fs"
import { dirname, isAbsolute, relative, sep } from "node:path"
import { Failure, detail } from "./error.js"
import { source, type Sources } from "./loader/resolve.js"

export function local(base: string, path: string): string {
  const name = relative(base, path)
  if (isAbsolute(name)) throw new Failure("output-error", "Use the same volume for the Drawing and its Variant.", 6)
  return name.split(sep).join("/")
}

export function rebase(saved: Variant, output: string): Variant {
  try {
    const path = realpathSync("matrix" in saved ? saved.matrix : saved.drawing)
    const target = local(realpathSync(dirname(output)), path)
    const entry = "matrix" in saved ? { matrix: target } : { drawing: target }
    return decodeVariant({ ...saved, ...entry, provenance: { ...saved.provenance, ...entry } })
  } catch (error) {
    throw new Failure("output-error", detail(error), 6)
  }
}

export function readJSON(input: string, files: Sources): unknown {
  const json = source(input, files)
  try {
    return JSON.parse(json)
  } catch (error) {
    throw new Failure("invalid-input", detail(error))
  }
}

export function variant(value: unknown): Variant {
  try {
    if (
      value &&
      typeof value === "object" &&
      "schemaVersion" in value &&
      typeof value.schemaVersion === "string" &&
      value.schemaVersion.startsWith("sumi.variant/") &&
      value.schemaVersion !== "sumi.variant/1" &&
      value.schemaVersion !== "sumi.variant/2"
    )
      throw new Failure("unsupported-version", "Unsupported Variant version.")
    return decodeVariant(value)
  } catch (error) {
    if (error instanceof Failure) throw error
    throw new Failure("invalid-input", detail(error))
  }
}

export function compareReplay(expected: Provenance, actual: Provenance): void {
  if ("matrix" in expected && (!("matrix" in actual) || actual.renderOrderIndex !== expected.renderOrderIndex))
    throw new Failure("replay-mismatch", "Changed renderOrderIndex.")
  const changes = (["sourceSha256", "inputsSha256", "sumiVersion", "geometryHash", "styleHash"] as const).filter(
    (key) => expected[key] !== undefined && expected[key] !== actual[key],
  )
  if (changes.length) throw new Failure("replay-mismatch", "Changed " + changes.join(", ") + ".")
}
