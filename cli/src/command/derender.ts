import { createHash } from "node:crypto";
import { createReadStream, realpathSync } from "node:fs";
import { TextDecoder } from "node:util";
import { preRender, type PreRender } from "moyo/core";
import { evaluate, decompile } from "moyo/derender";
import { Failure, detail } from "../error.js";
import type { Sources } from "../loader/resolve.js";
import { install } from "../output.js";
import type { Options } from "../parse.js";

async function read(input: string, files: Sources): Promise<string> {
  let bytes: Buffer;
  try {
    const path = input === "-" ? undefined : realpathSync(input);
    const stream = path ? createReadStream(path) : process.stdin;
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream) {
      if (!Buffer.isBuffer(chunk) || (size += chunk.length) > 4_194_304)
        throw new Failure("invalid-input", "SVG input limit exceeded.");
      chunks.push(chunk);
    }
    bytes = Buffer.concat(chunks);
    if (path) files.set(path, createHash("sha256").update(bytes).digest("hex"));
  } catch (error) {
    if (error instanceof Failure) throw error;
    throw new Failure("input-read-error", detail(error), 6);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Failure("invalid-input", "Expected UTF-8 SVG input.");
  }
}

export async function reopen({
  input,
  params,
  profile,
}: Options): Promise<{ tree: PreRender; provenance: null; files: Sources }> {
  if (Object.keys(params).length || profile !== undefined)
    throw new Failure("invalid-input", "An SVG has no Params or Profiles.");
  const files: Sources = new Map();
  const xml = await read(input, files);
  try {
    return { tree: preRender(evaluate(xml)), provenance: null, files };
  } catch (error) {
    throw new Failure("invalid-input", detail(error));
  }
}

export async function derender(options: Options): Promise<object> {
  const { input, output, overwrite } = options;
  const files: Sources = new Map();
  const xml = await read(input, files);
  let tsx: string;
  try {
    tsx = decompile(xml, options);
  } catch (error) {
    throw new Failure("invalid-input", detail(error));
  }
  if (!output) return { tsx };
  install(output, tsx, overwrite, files);
  return { output, bytes: Buffer.byteLength(tsx) };
}
