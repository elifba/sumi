import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import type { TestContext } from "node:test";
import pkg from "#manifest" with { type: "json" };

export function setup(t: TestContext) {
  mkdirSync(".local/tmp", { recursive: true });
  const cwd = mkdtempSync(".local/tmp/render.");
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  cpSync("lib/test/consumer", cwd, { recursive: true });
  const read = (name: string) => readFileSync(join(cwd, name), "utf8");
  const write = (name: string, text: string) => writeFileSync(join(cwd, name), text);
  function run(...args: string[]) {
    const result = spawnSync(resolve(pkg.bin.moyo), args, { cwd, encoding: "utf8" });
    assert.ifError(result.error);
    return result;
  }
  return { cwd, read, write, run };
}
