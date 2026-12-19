import { decodeVariant, type Provenance, type Variant } from "moyo/matrix";
import { Failure, detail } from "./error.js";
import { source, type Sources } from "./loader/resolve.js";

export function readJSON(input: string, files: Sources): unknown {
  const json = source(input, files);
  try {
    return JSON.parse(json);
  } catch (error) {
    throw new Failure("invalid-input", detail(error));
  }
}

export function variant(value: unknown): Variant {
  try {
    if (
      value &&
      typeof value === "object" &&
      "schemaVersion" in value &&
      typeof value.schemaVersion === "string" &&
      value.schemaVersion.startsWith("moyo.variant/") &&
      value.schemaVersion !== "moyo.variant/1"
    )
      throw new Failure("unsupported-version", "Unsupported Variant version.");
    return decodeVariant(value);
  } catch (error) {
    if (error instanceof Failure) throw error;
    throw new Failure("invalid-input", detail(error));
  }
}

export function compareReplay(expected: Provenance, actual: Provenance): void {
  if ("matrix" in expected && (!("matrix" in actual) || actual.renderOrderIndex !== expected.renderOrderIndex))
    throw new Failure("replay-mismatch", "Changed renderOrderIndex.");
  const changes = (["sourceSha256", "inputsSha256", "moyoVersion", "geometryHash", "styleHash"] as const).filter(
    (key) => expected[key] !== undefined && expected[key] !== actual[key],
  );
  if (changes.length) throw new Failure("replay-mismatch", "Changed " + changes.join(", ") + ".");
}
