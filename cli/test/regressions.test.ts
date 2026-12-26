import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { test } from "node:test"
import pkg from "#manifest" with { type: "json" }
import { setup } from "./harness.ts"

test("inspect trace avoids full snapshot overhead and scan reports parameter trials in mm", (t) => {
  const { run, write } = setup(t)
  write(
    "box.svgx",
    'SVG({ params: { w: mm(10, [5, 20]) }, size: 40 }, (p) => <g id="grp"><rect id="r" width={p.w} height={5} /></g>)',
  )
  const trace = run("inspect", "box.svgx", "trace(#r)")
  assert.equal(trace.status, 0, trace.stderr)
  const traced = JSON.parse(trace.stdout).result
  assert.equal(traced.node.id, "r")
  assert.equal(traced.ancestors.at(-1).stableKey, "#grp")

  const scanned = run("inspect", "box.svgx", "scan(w, 8..12, 2)")
  assert.equal(scanned.status, 0, scanned.stderr)
  const rows = JSON.parse(scanned.stdout).result
  assert.equal(rows[0].unit, "mm")
  assert.deepEqual(
    rows.map((r: { value: number }) => r.value),
    [8, 10, 12],
  )
})

test("inspect preamble exits 6 with backend-unavailable when @babel/parser cannot be resolved", () => {
  const temp = mkdtempSync(join(tmpdir(), "sumi-nobabel-"))
  try {
    const file = join(temp, "entry.svgx")
    writeFileSync(file, 'export const doc = "Hello"\n<SVG size={10} />')
    const hook = join(temp, "block.mjs")
    writeFileSync(
      hook,
      `import { registerHooks } from "node:module";
      registerHooks({
        resolve(specifier, context, next) {
          if (specifier === "@babel/parser") {
            const err = new Error("blocked");
            err.code = "ERR_MODULE_NOT_FOUND";
            throw err;
          }
          return next(specifier, context);
        },
      });`,
    )
    const result = spawnSync(process.execPath, ["--import", hook, resolve(pkg.bin.sumi), "inspect", file, "preamble"], {
      encoding: "utf8",
    })
    assert.equal(result.status, 6, result.stderr)
    const payload = JSON.parse(result.stdout)
    assert.equal(payload.diagnostics[0].code, "backend-unavailable")
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})

test("MCP validates schema bounds and accepts a/b and locks", (t) => {
  const { cwd } = setup(t)
  const result = spawnSync(process.execPath, [resolve(pkg.bin.sumi), "mcp"], {
    cwd,
    input:
      [
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "1" } },
        }),
        JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
        JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "render", arguments: { input: "x.svgx", precision: 101 } },
        }),
      ].join("\n") + "\n",
    encoding: "utf8",
  })
  assert.equal(result.status, 0, result.stderr)
  const frames = result.stdout
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l))
  const list = frames.find((f) => f.id === 2).result.tools
  const diffTool = list.find((tool: { name: string }) => tool.name === "diff")
  assert.ok("a" in diffTool.inputSchema.properties && "b" in diffTool.inputSchema.properties)
  const verifyTool = list.find((tool: { name: string }) => tool.name === "verify")
  assert.ok("locks" in verifyTool.inputSchema.properties)
  const bad = frames.find((f) => f.id === 3).result.structuredContent
  assert.equal(bad.exitCode, 2)
  assert.equal(bad.diagnostics[0].code, "invalid-flag")
})

test("VS Code adapter resolves cli/svgx/tools.js and handles CRLF output", () => {
  const root = resolve(".")
  const dir = mkdtempSync(join(tmpdir(), "sumi-vscode-"))
  try {
    mkdirSync(join(dir, ".local/var/js/build/cli/svgx"), { recursive: true })
    const file = join(dir, "sample.svgx")
    writeFileSync(file, "<SVG size={10} />\r\n")
    writeFileSync(
      join(dir, ".local/var/js/build/cli/svgx/tools.js"),
      `process.stdout.write(${JSON.stringify(file + ":1:1: Test warning [Warning/test]\\r\\n")}); process.exit(1);\n`,
    )
    const script = `
      const Module = require("node:module");
      const origLoad = Module._load;
      let items = [];
      let lintHandler;
      Module._load = function(request, parent, isMain) {
        if (request === "vscode") {
          return {
            DiagnosticSeverity: { Error: 0, Warning: 1 },
            Position: class { constructor(l, c) { this.line = l; this.character = c; } },
            Range: class { constructor(a, b) { this.start = a; this.end = b; } },
            Diagnostic: class { constructor(r, m, s) { this.range = r; this.message = m; this.severity = s; } },
            languages: {
              createDiagnosticCollection: () => ({ set: (_u, d) => { items = d; }, delete: () => {} }),
              match: () => true,
              registerDocumentFormattingEditProvider: () => ({}),
            },
            workspace: {
              textDocuments: [],
              getWorkspaceFolder: () => ({ uri: { fsPath: ${JSON.stringify(dir)} } }),
              onDidOpenTextDocument: (fn) => { lintHandler = fn; return {}; },
              onDidSaveTextDocument: () => ({}),
              onDidCloseTextDocument: () => ({}),
            },
          };
        }
        return origLoad.apply(this, arguments);
      };
      const ext = require(${JSON.stringify(join(root, "etc/editors/vscode/extension.cjs"))});
      ext.activate({ subscriptions: [] });
      lintHandler({ fileName: ${JSON.stringify(file)}, uri: { fsPath: ${JSON.stringify(file)} }, version: 1, isClosed: false, getText: () => "", getWordRangeAtPosition: () => undefined });
      setTimeout(() => {
        if (items.length !== 1 || items[0].message !== "Test warning") { console.error(items); process.exit(1); }
      }, 300);
    `
    const result = spawnSync(process.execPath, ["-e", script], { encoding: "utf8" })
    assert.equal(result.status, 0, result.stderr)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
