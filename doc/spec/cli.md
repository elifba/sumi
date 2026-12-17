---
state: active
created: 2026-12-17
updated: 2026-12-17
---

# CLI specification

This document specifies the `moyo` command-line executable (`cli/`), the `run` script runner, and the stateless stdio
MCP adapter (`mcp`). Top-level boundaries and naming live in the [Moyo specification](../spec.md). Core SVG rules live
in the [Drawing specification](drawing.md). Variation models live in the [Matrix specification](matrix.md). Measurement,
verification, `Lock`, `SemanticDiff`, and wire payloads live in the [Protocol specification](protocol.md).

- [Commands](#commands)
- [Invocation and input kinds](#invocation-and-input-kinds)
- [Command contracts](#command-contracts)
- [Output streams, diagnostics, and exit codes](#output-streams-diagnostics-and-exit-codes)
- [File writes and batch safety](#file-writes-and-batch-safety)
- [Runtime, layout, and distribution](#runtime-layout-and-distribution)
- [MCP stdio adapter](#mcp-stdio-adapter)

## Commands

Every command name and every flag name is a single lowercase ASCII word matching `^[a-z0-9]+$`. The CLI uses no hyphens,
no underscores, and no short single-letter aliases such as `-h`, `-v`, or `-o`.

| Command                       | Accepted flags                                                                                                                               | Success on stdout                                                                                  |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `moyo render INPUT`           | `--format`, `--output`, `--overwrite`, `--variant`, `--matrix`, `--set`, `--profile`, `--proof`, `--precision`, `--jsonl`                    | JSON with inline `svg` (when `--output` is absent) or `output`, `provenance`, and optional `proof` |
| `moyo inspect INPUT [QUERY]`  | `--variant`, `--matrix`, `--set`, `--profile`, `--output`, `--overwrite`, `--jsonl`                                                          | JSON for `brief` (default), section, selector, or predicate call                                   |
| `moyo verify INPUT`           | `--policy`, `--checks`, `--lock`, `--baseline`, `--fix`, `--variant`, `--matrix`, `--set`, `--profile`, `--output`, `--overwrite`, `--jsonl` | JSON report with effective checks, `findings`, optional `relaxedFrom`, and optional `variant`      |
| `moyo diff INPUT_A [INPUT_B]` | `--baseline`, `--sequence`, `--lock`, `--output`, `--overwrite`, `--jsonl`                                                                   | JSON wrapping `SemanticDiff` (`moyo.diff/1`)                                                       |
| `moyo derender INPUT`         | `--target`, `--keep`, `--output`, `--overwrite`                                                                                              | JSON with inline `tsx` (when `--output` is absent) or `output`                                     |
| `moyo run INPUT`              | `--save`, `--output`, `--overwrite`, `--format`, `--variant`, `--set`, `--profile`, `--precision`                                            | Raw formatted SVG bytes, or empty stdout with `--save` or `--output`                               |
| `moyo mcp`                    | None                                                                                                                                         | Stateless JSON-RPC 2.0 MCP frames over stdio                                                       |
| `moyo --help`                 | None                                                                                                                                         | Plain-text usage summary                                                                           |
| `moyo COMMAND --help`         | None                                                                                                                                         | Plain-text usage summary for one command                                                           |
| `moyo --version`              | None                                                                                                                                         | JSON with `version`, `runtime`, `contracts`, and `dependencies`                                    |

The first five commands (`render`, `inspect`, `verify`, `diff`, `derender`) form the machine and MCP surface. `run` is
the raw-output and shebang command and does not appear in MCP. `mcp` is the stdio transport adapter.

On `render`, `inspect`, `verify`, and `run`, you can omit the positional `INPUT` and pass `--variant FILE.json` to load
a saved `Variant`. `moyo --help` and `moyo COMMAND --help` reject extra arguments, write plain text to stdout, and exit
with code `0`. `moyo --version` rejects extra arguments, spawns no subprocesses, and prints static JSON containing
`version`, `runtime` (`node` or `bun`), `contracts` (schema versions for the six `moyo.*/1` payloads), and
`dependencies`.

## Invocation and input kinds

Flags use long `--name` syntax. A value-taking flag accepts `--name value` or `--name=value`. A valueless switch takes
no value and rejects `=value`. Pass flags anywhere before `--`. After `--`, the parser treats every remaining token as a
positional operand so paths or queries that start with `-` remain valid. Reject unknown flags, missing values, extra
positional arguments, and duplicate non-repeatable flags with exit code `2`.

Only `--set`, `--lock`, and `--checks` are repeatable. `--set k=v` rejects duplicate keys. Every other flag can appear
at most once. Commands never request interactive input.

Phase 1 accepts `-` for standard input only as `INPUT` on `derender -`, because its input is always SVG. Reject `-` as
an input on every other command. Reject `-` as an `--output` destination.

The CLI dispatches input kinds by these explicit rules:

1. `.svg` (case-insensitive): Always route to the untrusted `Derender` path under W3C SVG2 secure static mode
   (`reopened-svg` stage), regardless of file content. Accept `.svg` on `inspect`, `verify`, `diff`, and `derender`.
   Reject `.svg` on `render` and `run` with exit code `2`. Reject `--set`, `--profile`, `--variant`, `--matrix`,
   `--proof`, and `--fix` on `.svg` inputs with exit code `2`.
2. `.json` (case-insensitive): Decode through `core`'s strict JSON `codec` using `schemaVersion` without executing code.
   Accept `moyo.variant/1` (`Variant`) where a `Variant` is permitted, and accept `moyo.scene/1` (`SceneSnapshot`) on
   `--baseline`. Reject unknown JSON shapes or unsupported `schemaVersion` values with exit code `2`.
3. `.ts`, `.tsx`, `.js`, and `.mjs` (case-insensitive): Load as host-authorized executable code. Distinguish a `Drawing`
   (default `<SVG />` `VNode` or `drawing(...)`) from a `Matrix` (`matrix(...)`) through the runtime descriptor created
   by those builders. Never infer a `Matrix` cell or module kind from a filename suffix.
4. Extensionless files with a Moyo shebang: If an extensionless file starts with a first line matching `^#!.*\bmoyo\b`,
   load it as host-authorized TSX with the hashbang line handled under standard ECMAScript syntax. This enables
   executable extensionless scripts across `run`, `render`, `inspect`, `verify`, and `diff`. Reject extensionless files
   without a matching first line with exit code `2`. External tools such as `tsc`, `tsgo`, `oxfmt`, `oxlint`, language
   servers, and typed ESM `import` statements require `.tsx` or `.ts` extensions, so keep shared modules, imported
   components, and `Matrix` files with explicit extensions. When you format an extensionless script with `oxfmt`, pass
   `--stdin-filepath`.

Resolve CLI file paths relative to the current working directory. Inside a saved `Variant`, resolve its referenced
`drawing` or `matrix` path relative to the `Variant` file per
[Variant and Provenance](matrix.md#variant-and-provenance). Reject paths that contain null bytes.

## Command contracts

### Shared override flags

`render`, `inspect`, `verify`, and `run` accept `--set k=v` and `--profile NAME`. Decode each `--set` value against the
target `Param` schema, including JSON for custom `Paper` objects. Reject duplicate keys, unknown `Param` names, and
invalid values with exit code `2`. A CLI `--set` or `--profile` override wins over saved `Variant` or generated `Matrix`
values.

### `render`

`render` builds a `Drawing`, one `Matrix` cell (`--variant ID`), all `Matrix` cells (`--matrix`), or a saved `Variant`.
A `Matrix` input requires either `--variant ID` or `--matrix`. Reject simultaneous `--variant` and `--matrix`.

`--format` accepts `svg`, `png`, or `pdf`. When you omit `--format`, the CLI infers it from a recognized `--output`
suffix and otherwise defaults to `svg`. Reject a conflicting `--format` and `--output` suffix with exit code `2`.

The `png` and `pdf` formats require `--output` (a directory when `--matrix` is set). The `png` encoder uses optional
host `rsvg-convert` (`librsvg`). The `pdf` encoder uses the optional Rust/Wasm backend. If a requested encoder is
absent, return exit code `6` with code `backend-unavailable`.

`--precision N` sets decimal places for SVG serialization and canonical hashes (`0` through `100`, integer, default
`4`).

When you omit `--output` for SVG, stdout JSON includes inline `svg` and `provenance`. When you pass `--output`, stdout
JSON omits inline `svg` and includes `output`, `bytes`, and `provenance`.

`--proof` prepares fiducials and the `M1 <key>` tag per [Proof registration](drawing.md#proof-registration). With
`--proof`, `--profile` selects the review appearance only while the clean `Profile` and `Provenance` remain unchanged.
Include the proof registration record for each sheet in stdout JSON, including when writing to `--output`.

Phase 1 keeps extra PNG and PDF controls (such as DPI, imposition, and embedded label fonts) in the `moyo/export`
library API. Phase 2 reserves `--crop` for microscope output. Deferred PDF container attachments use repeatable
`--embed variant` and `--embed source`.

### `inspect`

`inspect` queries a rendered tree, an external `.svg` file, or a `Matrix` definition. When you omit `QUERY`, it defaults
to `brief`.

Accepted sections are `brief` (concise summary of roughly 300 tokens), `anchors` (`<Repeat>` run summaries), `nodes`
(expanded subtree with `NodeMeta` and boxes), `meta` (document metadata and `Provenance`), `matrix` (axis metadata
routed directly to `matrix` without calling `inspectScene`), `inventory` (plotter, laser, and print profiles in
millimeters), and `snapshot` (full-precision `SceneSnapshot` `moyo.scene/1` suitable as a `Lock` or `diff` baseline).

`inspect INPUT matrix` requires a `Matrix` input and rejects `--variant` and `--matrix`.
`inspect INPUT --matrix [QUERY]` runs a scene query on every expanded cell in expansion order. Reject simultaneous
`--variant` and `--matrix`.

For selectors, treat a dot after `#` literally (`#ZIGZ.DOWN`). A leading dot selects a class (`.angle`). An asterisk
matches zero or more characters within one ID (`#*_rib`, `#slant-row-*`). Accept exact occurrence paths such as
`/svg/path[0]` and `#Squares/path[0]`. Empty matches return `[]` in JSON.

Accepted predicate calls are `distance`, `pitch`, `contains`, `overlaps`, `aligned`, `spacing`, and `clearance`. Pass
comma-separated selectors, finite numeric literals, axis tokens (`x` or `y`), box tokens (`inner`, `trim`, or `bleed`),
or `basis` tokens (`centerline` or `ink`). Because XML `NCName` values cannot contain `#`, `,`, `(`, `)`, or whitespace,
unquoted selectors stay unambiguous. Reject nested calls and unknown tokens with exit code `2` (`invalid-query`). Phase
2 adds `sensitivity()` and `sweep(...)`.

Quote shell queries that contain globs or brackets. For example, `moyo inspect sheet.tsx 'clearance(#frame,trim)'` maps
to MCP `inspect` with `{"input":"sheet.tsx","query":"clearance(#frame,trim)"}`. Likewise,
`moyo inspect sheet.tsx '#Squares/path[0]'` maps to `{"input":"sheet.tsx","query":"#Squares/path[0]"}`.

An inspection that contains unknown bounds still exits with code `0`.

### `verify`

`verify` checks `Provenance` hashes for a saved `Variant`, runs drawing-local `checks`, runs `--policy`, runs
`--checks`, enforces `--lock` against `--baseline`, and computes safe repairs with `--fix`.

`--policy` takes one built-in name (`print`, `plotter`, or `laser`) or a host-authorized `.ts` or `.js` `Policy` module.
Repeatable `--checks FILE.json` loads strictly data-only saved `Check` records (`perpendicularPitch`, `equalSpacing`,
and `minInkClearance`) without executing code.

Repeatable `--lock TARGET` requires `--baseline`. If you pass `--lock` without `--baseline`, fail with exit code `2`
(`missing-baseline`).

`--fix` applies `safe: true` patches in memory, re-evaluates combined patches against the final state, and includes the
patched `Variant` JSON on stdout alongside the report. For a bare `Drawing`, `--fix` synthesizes a new `Variant` record
containing the effective patched inputs and `Provenance`. When you pass `--output` with `--fix` and at least one safe
patch applies, write the patched `Variant` JSON to `--output` and set `patched: true`. When no safe patch applies, set
`patched: false` and write no file. Refuse `--fix` with a single-file `--output` on a `--matrix` multi-cell repair.
`verify` never modifies `.tsx` source files in place.

When you pass `--output` without `--fix`, write the JSON verification report to `--output`. Basic `--matrix`
verification ships in Phase 1. Axis-clustered failure summaries wait for Phase 2.

### `diff`

`diff` emits `SemanticDiff` (`moyo.diff/1`) in four modes:

1. Two positional inputs (`moyo diff INPUT_A INPUT_B`): `INPUT_A` is side `A` and `INPUT_B` is side `B`. If either side
   is an external `.svg`, run `inkscape` mode. To compare two `Matrix` cells in Phase 1, pass two saved `Variant` JSON
   files.
2. Baseline (`moyo diff CURRENT --baseline REF`): `REF` is side `A` and `CURRENT` is side `B`.
3. Sequence (`moyo diff MATRIX --sequence`): Emit adjacent pairs in expansion order. Reject a second positional input
   and reject `--baseline`.

On both `verify` and `diff`, prefix Git revisions on `--baseline` with `git:` (for example `git:HEAD~1` or `git:main`)
so branch or tag names never collide with filesystem paths. An unprefixed `--baseline` value is always a filesystem path
(a `SceneSnapshot`, an `.svg` file, a `Variant` JSON file, or a source module). Git execution stays strictly inside
`cli/` and never enters `lib/`. Checked-out `.tsx` or `.ts` baselines run as host-authorized code. Outside a Git
repository or when the revision does not exist, fail with exit code `2` (`missing-baseline`).

Repeatable `--lock TARGET` guards compare against side `A`. Reject `--set` and `--profile` on `diff`.

### `derender`

`derender` converts an external SVG file (or `-` for standard input) into canonical `.tsx` source through the untrusted
`Derender` pipeline with no `eval`.

`--target '#id'` extracts one reusable fragment and its transitive dependencies by literal ID. `--keep ids` retains
unused auto-generated Inkscape IDs. Reject any `--keep` value other than `ids` with exit code `2`.

The `Decompile` emitter writes `oxfmt`-clean `.tsx` directly so browser hosts and standalone binaries produce formatted
output without an external formatter dependency. When `oxfmt` is available in the CLI environment, the CLI also passes
the emitted `.tsx` through `oxfmt`'s programmatic API using the repository defaults (`printWidth: 120`, 2-space
indentation, semicolons, and double quotes).

When you omit `--output`, stdout JSON includes inline `tsx`. When you pass `--output`, stdout JSON omits inline `tsx`
and includes `output` and `bytes`.

### `run`

`run` renders one document (`Drawing`, saved `Variant`, or `Matrix` with `--variant ID`) for terminal pipelines and
shebang scripts. It loads the exact same side-effect-free `export default` module as `render`, with no separate DSL, no
global scope injection, and no source-level disk write.

By default, `run` writes canonical formatted SVG bytes directly to stdout with no JSON envelope.

`--save` writes `<stem>.<ext>` beside the input file (`srv/copperplate.tsx` writes `srv/copperplate.svg`, and
extensionless `srv/copperplate` writes `srv/copperplate.svg`, where `<ext>` matches `--format`). Accept `--save` only
for a single `Drawing` input. Reject `--save` on `Matrix` or `Variant` inputs, and reject `--save` combined with
`--output`, with exit code `2`.

When you pass `--save` or `--output`, stdout stays empty on success and the file follows the no-clobber (`--overwrite`),
source-protection, and atomic installation rules. The `png` and `pdf` formats require `--output` or `--save`.

Reject `--matrix`, `--jsonl`, `--proof`, `--policy`, `--checks`, `--lock`, `--baseline`, `--fix`, `--sequence`,
`--target`, and `--keep` with exit code `2`.

If `run` fails, stdout stays empty so shell redirection such as `./copperplate > out.svg` never writes error text or
JSON into the SVG file. Write the human diagnostic to stderr and exit with code `2`, `6`, or `130`.

Use `#!/usr/bin/env -S moyo run` to write SVG to stdout, or `#!/usr/bin/env -S moyo run --save` to write `<stem>.svg`
beside the script.

### `mcp`

`mcp` starts the optional stateless MCP server over stdio. It rejects positional arguments and all flags except
`--help`.

## Output streams, diagnostics, and exit codes

The five machine commands (`render`, `inspect`, `verify`, `diff`, `derender`) write compact UTF-8 JSON to stdout ending
with a single newline `\n`. Machine output contains no ANSI terminal control codes and uses deterministic key order.

A successful single-result JSON response includes `"ok": true`, `"command": "<verb>"`, and the command payload fields.
When a machine command fails (including exit codes `2` and `6`), stdout still emits a structured JSON object
`{"ok":false,"exitCode":N,"diagnostics":[...]}` so CLI and MCP results stay symmetric. Stderr receives the
human-readable diagnostic summary.

JSON Lines (`--jsonl`) is accepted on `render`, `inspect`, `verify`, and `diff`. It writes one complete compact JSON
object per line in sequence order: `{"type":"result","command":"...","index":0,...}` or
`{"type":"error","command":"...","index":0,"diagnostics":[...]}`. The final line is always
`{"type":"summary","succeeded":N,"failed":M,"exitCode":C}`. For a single success, the final line is
`{"type":"summary","succeeded":1,"failed":0,"exitCode":0}`. In `--jsonl` mode, do not duplicate emitted error records on
stderr.

Each diagnostic entry uses `{"code":"...","detail":"..."}` with optional `target` and `source`
(`{"file","line","column"}`). Escape terminal control characters inside any document-supplied text written to stderr.

| Exit | Diagnostic codes                                                                                                                                                            |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 130  | `cancelled`                                                                                                                                                                 |
| 2    | `invalid-flag`, `invalid-input`, `invalid-query`, `unsupported-version`, `module-load-error`, `ambiguous-import`, `validation-error`, `missing-baseline`, `replay-mismatch` |
| 6    | `backend-unavailable`, `input-read-error`, `output-exists`, `output-collision`, `output-error`                                                                              |
| 5    | `lock-violation`                                                                                                                                                            |
| 4    | `policy-failure`                                                                                                                                                            |
| 3    | `needs-dom`, `incomplete-verification`, `incomplete-diff`                                                                                                                   |

When multiple outcomes occur, return the first applicable exit code in this precedence order:

| Exit | Outcome                                                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 130  | `SIGINT` or `SIGTERM` cancellation                                                                                                               |
| 2    | Invalid flag, invalid input, missing baseline, or replay mismatch                                                                                |
| 6    | Unavailable backend or file input or output error                                                                                                |
| 5    | `Lock` violation on `verify` or `diff`                                                                                                           |
| 4    | `Policy` or `Check` failure on `verify`                                                                                                          |
| 3    | Incomplete verification or `incomplete` `SemanticDiff` verdict, including required unresolved measurements                                       |
| 0    | Success (including `inspect` with unknown bounds, and `diff` verdicts `identical`, `style-only`, or `geometry-changed` with no `Lock` violation) |

`SIGINT` and `SIGTERM` mark the command cancelled. Cancellation skips installing uncommitted output files, removes
temporary files, and exits with code `130`. Browser-only DOM enrichment runs in Playwright or `iris`. `inspect` can
report unknown bounds and succeed with exit code `0`. `verify` cannot certify a required unknown measurement.

## File writes and batch safety

Machine commands write files only when `--output` is given. `run` writes files only when `--output` or `--save` is
given.

Resolve real paths for existing files and refuse to overwrite any source input, imported local module, `Variant`,
`--baseline`, `--checks`, or `--policy` file, even when `--overwrite` is set (exit code `6`, `output-error`).

If a non-source destination already exists, fail with exit code `6` (`output-exists`) unless `--overwrite` is set.

Write complete bytes to a temporary file inside the destination directory and flush its contents before installation.
Install with a no-clobber link by default, or an atomic rename when `--overwrite` is set. Remove temporary files on
failure or cancellation so an incomplete file is never installed. Emit success JSON on stdout only after file
installation completes.

For `render --matrix --output DIR`, `DIR` must already exist as a directory. If it is absent or is not a directory, fail
with exit code `6` (`output-error`). Preflight every destination before writing any file. Encode each `variantId` into
one portable filename component by keeping ASCII `[A-Za-z0-9._-]` unchanged and percent-encoding every other UTF-8 byte
as lowercase `%xx`, then append `.<ext>`. Reject `.`, `..`, trailing dots or spaces, Windows reserved device names
(`CON`, `PRN`, `AUX`, `NUL`, `COM1` through `COM9`, and `LPT1` through `LPT9`, case-insensitive, with or without an
extension), paths outside `DIR`, and case-insensitive collisions across cells with exit code `6` (`output-collision`).
Report each written file and each failure in cell order. Keep successful files and return exit code `6` for a partial
batch.

## Runtime, layout, and distribution

The `cli/` directory follows the repository single-word naming rule:

- `cli/src/index.ts`: Entrypoint that dispatches each command through lazy dynamic `import()` so `run` and `--version`
  skip loading unused subsystems such as `derender`, `audit`, `mcp`, or optional encoders.
- `cli/src/parse.ts`: Strict flag and `inspect` query parser.
- `cli/src/output.ts`: JSON, JSON Lines, stderr escaping, and atomic file installation.
- `cli/src/error.ts`: Diagnostic codes and exit-code precedence.
- `cli/src/command/`: One module per verb (`render.ts`, `inspect.ts`, `verify.ts`, `diff.ts`, `derender.ts`, `run.ts`,
  `mcp.ts`).
- `cli/src/loader/`: Host loaders and resolution (`node.ts`, `bun.ts`, `resolve.ts`, `git.ts`).
- `cli/test/`: Integration, JSON Lines, MCP parity, and standalone smoke tests.

Source imports such as `./parallel-pen.js` refer to the emitted module. In a source workspace, resolve an absent
relative `.js` entry to its unique `.ts` or `.tsx` source. Reject ambiguous candidates across loaders with exit code `2`
(`ambiguous-import`).

Development and `npm` usage target `Node 26+`. The Node loader uses `module.registerHooks` and `oxc-transform` for user
`.tsx` compilation and `moyo/*` package subpath resolution.

Zero-dependency standalone binaries compile with
`bun build --compile --no-compile-autoload-dotenv --no-compile-autoload-bunfig`. A thin `Bun.plugin` hook resolves
`moyo`, `moyo/jsx-runtime`, `moyo/jsx-dev-runtime`, and canonical `moyo/*` subpaths inside user `.tsx` files without
`node_modules`. Release automation runs an isolated `./moyo render` smoke test (plus `run` and `derender` checks)
outside any `node_modules` directory.

The CLI reads no implicit configuration environment variables. It uses `PATH` only to locate optional `rsvg-convert` and
`git`. Autoloading of `.env` and `bunfig.toml` stays disabled in compiled binaries.

`core` and `derender` have no dependency on `oxfmt`. `exportSVG` formats SVG directly, and `Decompile` emits
`oxfmt`-clean `.tsx` directly. The CLI loads `oxfmt` optionally when present in the host environment and adds no
competing formatter.

## MCP stdio adapter

`moyo mcp` exposes exactly five tools: `render`, `inspect`, `verify`, `diff`, and `derender`. It omits `run` and `mcp`.

Each tool schema maps CLI flags 1:1 to JSON properties. Single-word flags keep their exact lowercase names. Repeatable
`--set` maps to a `set` object, repeatable `--lock` maps to `lock` (string array), repeatable `--checks` maps to
`checks` (string array), and valueless switches map to booleans.

Stdout carries strictly MCP JSON-RPC frames. Send human diagnostics to stderr only. Tools return the same structured
JSON payload and `diagnostics` array as the CLI. Domain outcomes (exit codes `3`, `4`, and `5`) retain their full
`findings` or `SemanticDiff` JSON payload alongside `ok: false` and `exitCode`. Binary `png` and `pdf` formats still
require `output`.

| Tool       | Arguments                                      | Success             | Example error                                         |
| ---------- | ---------------------------------------------- | ------------------- | ----------------------------------------------------- |
| `render`   | `{"input":"copperplate.tsx"}`                  | `svg`, `provenance` | `backend-unavailable` for a requested missing encoder |
| `inspect`  | `{"input":"sheet.tsx","query":"inventory"}`    | Physical inventory  | `invalid-query` for a malformed query                 |
| `verify`   | `{"input":"sheet.tsx","policy":"print"}`       | Checks and Findings | `needs-dom` for an unresolved required bound          |
| `diff`     | `{"input":"sheet.tsx","baseline":"prior.svg"}` | `SemanticDiff`      | `missing-baseline` for an absent reference            |
| `derender` | `{"input":"classic.svg","target":"#ZIGZ"}`     | `tsx`               | `invalid-input` for a missing selection               |
