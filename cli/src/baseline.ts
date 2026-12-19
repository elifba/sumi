import { decode, digest, name, nullable, object, oneOf, type Decoded, type Guard } from "#codec";
import { decodeScene, type SceneSnapshot } from "moyo/wire";

const path: Guard<string> = (value, key): value is string =>
  name(value, key) && !value.startsWith("/") && !value.includes("\0") && !value.includes("\\");
const provenance = object({
  drawing: path,
  sourceSha256: digest,
  inputsSha256: digest,
  geometryHash: digest,
  styleHash: digest,
  moyoVersion: name,
});
export type Provenance = Decoded<typeof provenance>;
const scene: Guard<SceneSnapshot> = (value): value is SceneSnapshot => {
  decodeScene(value);
  return true;
};
const baseline = object({ schemaVersion: oneOf("moyo.baseline/1"), snapshot: scene, provenance: nullable(provenance) });
type Baseline = Decoded<typeof baseline>;

export function decodeBaseline(value: unknown): Baseline {
  const result = decode(baseline, value);
  if (result.provenance) {
    for (const key of ["sourceSha256", "inputsSha256"] as const) {
      if (result.snapshot[key] !== result.provenance[key]) throw new TypeError("Missing or mismatched " + key + ".");
    }
  }
  return result;
}
