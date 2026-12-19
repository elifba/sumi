import {
  lstatSync,
  statSync,
  linkSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
  openSync,
  readSync,
  readFileSync,
  closeSync,
  realpathSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { Failure, detail } from "./error.js";
import type { Sources } from "./loader/resolve.js";

function script(path: string): boolean {
  if (/\.(?:tsx?|m?js)$/i.test(path)) return true;
  const fd = openSync(path, "r");
  try {
    const data = Buffer.alloc(4096);
    const size = readSync(fd, data);
    const start = data.subarray(0, size).toString();
    if (!start.startsWith("#!")) return false;
    const complete = size < data.length || /[\r\n]/.test(start);
    return /^#![^\r\n]*\bmoyo\b/.test(complete ? start : readFileSync(path, "utf8"));
  } finally {
    closeSync(fd);
  }
}

export function install(path: string, content: string, overwrite: boolean, files: Sources): void {
  try {
    const dest = lstatSync(path, { throwIfNoEntry: false });
    if (dest) {
      if (!dest.isFile() || files.has(realpathSync(path)) || script(path))
        throw new Failure("output-error", "Cannot replace this destination.", 6);
      for (const file of files.keys()) {
        const { dev, ino } = statSync(file);
        if (dev === dest.dev && ino === dest.ino) throw new Failure("output-error", "Cannot replace a source file.", 6);
      }
      if (!overwrite) throw new Failure("output-exists", "The output file already exists.", 6);
    }
    const temp = mkdtempSync(join(dirname(path), ".moyo-"));
    try {
      const artifact = join(temp, "artifact");
      writeFileSync(artifact, content, { flush: true });
      if (overwrite) renameSync(artifact, path);
      else linkSync(artifact, path);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  } catch (error) {
    if (error instanceof Failure) throw error;
    const exists = error instanceof Error && "code" in error && error.code === "EEXIST";
    throw new Failure(exists ? "output-exists" : "output-error", detail(error), 6);
  }
}

export function response(
  command: string,
  payload: object,
  error?: Failure,
): { ok: boolean; command: string; exitCode: number; diagnostics: { code: string; detail: string }[] } {
  const exitCode = error?.exitCode ?? 0;
  const diagnostics = error ? [{ code: error.code, detail: error.message }] : [];
  return { ok: !error, command, exitCode, diagnostics, ...payload };
}

export function report(command: string, jsonl: boolean, payload: object, error?: Failure): void {
  const result = response(command, payload, error);
  const { exitCode } = result;
  if (jsonl) {
    console.log(JSON.stringify({ type: error ? "error" : "result", ...result }));
    console.log(JSON.stringify({ type: "summary", succeeded: error ? 0 : 1, failed: error ? 1 : 0, exitCode }));
  } else console.log(JSON.stringify(result));
}
