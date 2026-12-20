import { decode, nullable, object, oneOf, type Decoded, type Guard } from "#codec"
import { decodeProvenance, type Provenance } from "@roktas/sumi/matrix"
import { decodeScene, type SceneSnapshot } from "@roktas/sumi/wire"

const provenance: Guard<Provenance> = (value): value is Provenance => {
  decodeProvenance(value)
  return true
}
const scene: Guard<SceneSnapshot> = (value): value is SceneSnapshot => {
  decodeScene(value)
  return true
}
const baseline = object({ schemaVersion: oneOf("sumi.baseline/1"), snapshot: scene, provenance: nullable(provenance) })
type Baseline = Decoded<typeof baseline>

export function decodeBaseline(value: unknown): Baseline {
  const result = decode(baseline, value)
  if (result.provenance) {
    for (const key of ["sourceSha256", "inputsSha256"] as const) {
      if (!result.provenance[key] || result.snapshot[key] !== result.provenance[key])
        throw new TypeError("Missing or mismatched " + key + ".")
    }
  }
  return result
}
