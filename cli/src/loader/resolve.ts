import { existsSync, readFileSync, realpathSync } from "node:fs";
import { extname } from "node:path";
import { createHash } from "node:crypto";
import { Failure, detail } from "../error.js";

export type Sources = Map<string, string>;

export function source(path: string, files: Sources): string {
  try {
    const canonical = realpathSync(path);
    const extension = extname(path).toLowerCase();
    if (/\.svg$/i.test(canonical) || (extension !== ".json" && /\.json$/i.test(canonical)))
      throw new Failure("invalid-input", "Cannot load SVG or JSON data as code.");
    const bytes = readFileSync(canonical);
    files.set(canonical, createHash("sha256").update(bytes).digest("hex"));
    return bytes.toString("utf8");
  } catch (error) {
    if (error instanceof Failure) throw error;
    throw new Failure("input-read-error", detail(error), 6);
  }
}

export function resolve(path: string): string {
  if (!/\.(?:tsx?|m?js|json)$/i.test(path)) throw new Failure("invalid-input", `Unsupported local import ${path}.`);
  if (!path.endsWith(".js") || existsSync(path)) return path;
  const stem = path.slice(0, -3);
  const ts = stem + ".ts";
  const tsx = ts + "x";
  if (!existsSync(ts)) return existsSync(tsx) ? tsx : path;
  if (existsSync(tsx)) throw new Failure("ambiguous-import", `Both ${ts} and ${tsx} exist.`);
  return ts;
}

export async function load(input: string, files: Sources): Promise<unknown> {
  const extension = extname(input).toLowerCase();
  if (input === "-" || (extension && ![".ts", ".tsx", ".js", ".mjs"].includes(extension)))
    throw new Failure("invalid-input", "Expected a Drawing module.");
  try {
    const entry = realpathSync(input);
    if (/\.(svg|json)$/i.test(entry)) throw new Failure("invalid-input", "Expected a Drawing module.");
    if (!extension && !/^#![^\r\n]*\bmoyo\b/.test(source(entry, files)))
      throw new Failure("invalid-input", "Expected a Moyo shebang.");
    const loader = process.versions.bun ? await import("./bun.js") : await import("./node.js");
    return await loader.drawing(entry, files);
  } catch (error) {
    if (error instanceof Failure) throw error;
    if (!existsSync(input)) throw new Failure("input-read-error", detail(error), 6);
    throw new Failure("module-load-error", detail(error));
  }
}
