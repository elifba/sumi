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
`version`, `runtime` (`node` or `bun`), `contracts` (schema versions for all supported `moyo.*/1` payloads, including
`moyo.baseline/1` and `moyo.checks/1`), and `dependencies`.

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
   Accept `moyo.variant/1` (`Variant`) where a `Variant` is permitted (as `INPUT`, `--variant FILE.json`, or
   `--baseline`). Accept `moyo.baseline/1` and bare `moyo.scene/1` (`SceneSnapshot`) on `--baseline` only. Accept
   `moyo.checks/1` on `--checks` only. Reject misplaced record kinds, unknown JSON shapes, unknown keys, or unsupported
   `schemaVersion` values with exit code `2`.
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

When writing `Provenance`, resolve the original `drawing` or `matrix` entry to its canonical path. Store its normalized
POSIX path (`/` separators) relative to the destination file's parent directory. For inline results without a
destination file, use the current working directory. If no relative path exists, fail with exit code `6`
(`output-error`) before writing. Only a `Variant` repeats the same path at the top level. A `moyo.baseline/1` file
stores the source path only inside `provenance`.

## Command contracts

### Shared selection and override flags

For `render`, `inspect`, `verify`, and `run`, determine the scope in two steps. All selection errors exit with code `2`.

1. Before loading modules, reject conflicting flags (`invalid-flag`). These include `--variant` with `--matrix`, either
   selector on `inspect INPUT matrix`, and `--output` with `verify --matrix --fix`. A positional saved `Variant` already
   selects one document. Reject either selector with that input (`invalid-input`). Without a positional input,
   `--variant` requires a saved `Variant` file.
2. After loading a source module, use its descriptor to validate the selection before rendering (`invalid-input`). A
   `Drawing` accepts neither selector. The metadata query `inspect INPUT matrix` requires a `Matrix` and selects no
   cells. For all other queries and commands in this group, a `Matrix` requires `--variant ID` for one cell or
   `--matrix` for all cells. `run` accepts only one document.

`render`, `inspect`, `verify`, and `run` accept `--set k=v` and `--profile NAME`. Decode each `--set` value against the
target `Param` schema, including JSON for custom `Paper` objects. Reject duplicate keys, unknown `Param` names, and
invalid values with exit code `2`. A CLI `--set` or `--profile` override wins over saved `Variant` or generated `Matrix`
values.

### `render`

`render` builds a `Drawing`, one `Matrix` cell (`--variant ID`), all `Matrix` cells (`--matrix`), or a saved `Variant`.

`--format` accepts `svg`, `png`, or `pdf`. When you omit `--format`, the CLI infers it from a recognized `--output`
suffix and otherwise defaults to `svg`. Reject a conflicting `--format` and `--output` suffix with exit code `2`.

The `png` and `pdf` formats require `--output` (a directory when `--matrix` is set). The `png` encoder uses optional
host `rsvg-convert` (`librsvg`). The `pdf` encoder uses the optional Rust/Wasm backend. If a requested encoder is
absent, return exit code `6` with code `backend-unavailable`.

`--precision N` sets decimal places for SVG serialization and canonical hashes (`0` through `100`, integer, default
`4`).

For a complete render, include `complete: true` and `provenance` in stdout JSON. Without `--output`, include inline
`svg`. With `--output`, report the installed file's `output` and `bytes` and omit inline `svg`.

If either projection remains unresolved, withhold both [canonical hashes](matrix.md#canonical-hashes). On an ordinary
`render` without `--proof`, emit the artifact as above, set `complete: false` and `provenance: null`, attach diagnostic
`incomplete-render` (or `needs-dom`), and exit with code `3`. On `render --proof`, if either clean digest,
`printedStyleHash`, or required mark clearance is unresolved, return code `3` with `incomplete-proof` (or `needs-dom`).
Leave the destination untouched and omit `svg`, `proof`, `output`, and `bytes`. Apply these rules independently to each
Matrix cell. Continue to install complete Proofs for other cells.

`--proof` prepares fiducials and the `M1 <key>` tag per [Proof registration](drawing.md#proof-registration). With
`--proof`, `--profile` selects the review appearance only while the clean `Profile` and `Provenance` remain unchanged.
Include the proof registration record for each completed Proof in stdout JSON, including when writing to `--output`.

Phase 1 keeps extra PNG and PDF controls (such as DPI, imposition, and embedded label fonts) in the `moyo/export`
library API. Phase 2 reserves `--crop` for microscope output. Deferred PDF container attachments use repeatable
`--embed variant` and `--embed source`.

### `inspect`

`inspect` queries a rendered tree, an external `.svg` file, or a `Matrix` definition. When you omit `QUERY`, it defaults
to `brief`.

Accepted sections are `brief` (concise summary of roughly 300 tokens), `anchors` (`<Repeat>` run summaries), `nodes`
(expanded subtree with `NodeMeta` and boxes), `meta` (document metadata and `Provenance`), `matrix` (axis metadata
routed directly to `matrix` without calling `inspectScene`), `inventory` (plotter, laser, and print profiles in
millimeters), and `snapshot` (full-precision `SceneSnapshot` `moyo.scene/1` paired with its `Provenance` when
available).

On a single document, `inspect INPUT snapshot` emits `snapshot` (`moyo.scene/1`) and `provenance` from the same render.
Use `provenance: null` for an external `.svg` or incomplete render. With `--output FILE.json`, write only
`{"schemaVersion":"moyo.baseline/1","snapshot":...,"provenance":...}` to the file. Report `output` and `bytes` on stdout
and omit the inline snapshot.

On `--baseline`, strictly decode the wrapper, the `moyo.scene/1` snapshot, and any non-null `Provenance`. Require both
`sourceSha256` and `inputsSha256` in each part of a non-null pair. Compare each fingerprint across the pair before
passing the two parts separately to `audit`. Reject a missing or mismatched fingerprint with exit code `2`
(`invalid-input`). The same source can produce different geometry with different Params. A bare snapshot or a baseline
with `provenance: null` supports `diff` without a Lock. If a requested Lock lacks Provenance or required digests, fail
with exit code `2` (`missing-baseline`).

`inspect INPUT --matrix [QUERY]` runs a scene query on every expanded cell in expansion order.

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

`verify` checks `Provenance` hashes for a saved `Variant`, runs drawing-local `checks`, runs the `Matrix`-declared
`policy` (when present), runs `--policy`, runs `--checks`, enforces `--lock` against `--baseline`, and computes safe
repairs with `--fix`.

When a `Matrix` declares a `policy` (such as an `assembly` in [Authoring API](matrix.md#authoring-api)), `verify`
includes it automatically even when `--policy` is omitted. When you also pass `--policy` (one built-in name `print`,
`plotter`, or `laser`, or a host-authorized `.ts` or `.js` `Policy` module), `verify` composes the two additively: it
keeps all declared checks and their `relaxedFrom` or disabled-check provenance, adds non-overlapping checks from
`--policy`, deduplicates entries that share the same Check ID and identical definition, and rejects conflicting same-ID
definitions with exit code `2` (`invalid-input`). Drawing-local `checks` always run and cannot be silently dropped by
CLI `--policy`.

Repeatable `--checks FILE.json` loads strictly data-only `moyo.checks/1` files per
[Policy, Check, and Finding](protocol.md#policy-check-and-finding) without executing code. Reject duplicate Check IDs
within a file, across repeated `--checks` files, or colliding with any active `Policy` or drawing-local `Check` ID with
exit code `2` (`invalid-input`).

On `verify --matrix`, after evaluating every expanded cell, `audit` runs each whole-set Check (`scope: "matrix"`) once
across all expanded cells in expansion order and places its results in `setFindings`. A failing whole-set Check returns
exit code `4` even when every individual cell passes. On a single-cell invocation (`--variant ID` or a saved cell
`Variant`), if the `Matrix`'s effective `Policy` includes one or more `scope: "matrix"` Checks, list their IDs in
`uncertifiedChecks`, emit diagnostic `incomplete-verification`, and return exit code `3` unless a higher-precedence exit
code applies.

Repeatable `--lock TARGET` requires `--baseline`. If you pass `--lock` without `--baseline`, fail with exit code `2`
(`missing-baseline`).

`--fix` collects `safe: true` patches in Finding order, then suggestion order. Resolve conflicts by input owner under
[Policy, Check, and Finding](protocol.md#policy-check-and-finding). Apply compatible patches together in memory. Require
a complete final verification and all four repair invariants before returning or writing a repaired Variant. If
`uncertifiedChecks` is nonempty, a single cell cannot establish this proof. Keep the original state and report the
missing coverage. Use `verify INPUT --matrix --fix` to evaluate the repair with all cells present.

- If at least one candidate patch applies and the combined final proof passes, set `patched: true`, emit `variant`
  (synthesizing a new `moyo.variant/1` for a bare `Drawing`, rebased per the path rules above), install `--output` on
  single-document runs (with stdout `variant` matching the written file), and return `findings`, `setFindings`, and
  `exitCode` for the final post-repair state. A measurable partial improvement can still leave a Check failing with exit
  code `4` while `patched` is `true`.
- If no candidate patch exists, patches conflict, or the combined proof fails, set `patched: false`, omit `variant`, and
  write no `--output` file (preserving any existing destination even when `--overwrite` is set). When a candidate
  combination failed, attach diagnostic `repair-rejected` explaining why. Return `findings`, `setFindings`, and
  `exitCode` for the original unpatched state.

For `verify INPUT --matrix --fix`, read the repaired cells from stdout JSON or JSON Lines. Each item preserves its
original `variantId`. Only cells whose effective inputs changed after a successful combined proof carry `patched: true`
and a `variant` relative to the working directory. This includes every cell affected by a shared Param change. All other
cells carry `patched: false` and omit `variant`. If all required Checks can run on one cell, use
`verify INPUT --variant ID --fix --output FILE.json` to save its repair. `verify` never modifies `.tsx` source files in
place.

Basic `--matrix` verification ships in Phase 1. Axis-clustered failure summaries wait for Phase 2.

### `diff`

`diff` emits `SemanticDiff` (`moyo.diff/1`) through three mutually exclusive invocation forms covering the four
[Semantic Diff](protocol.md#semantic-diff) modes. Reject any other combination with exit code `2` (`invalid-flag`)
before loading modules:

1. Two positional inputs (`moyo diff INPUT_A INPUT_B`): `INPUT_A` is side `A` and `INPUT_B` is side `B`. Reject
   `--baseline` and `--sequence`. If either side is an external `.svg`, run `inkscape` mode. To compare two `Matrix`
   cells in Phase 1, pass two saved `Variant` JSON files.
2. Baseline (`moyo diff CURRENT --baseline REF`): `REF` is side `A` and `CURRENT` is side `B`. Reject a second
   positional input and reject `--sequence`.
3. Sequence (`moyo diff MATRIX --sequence`): Emit adjacent pairs `(cell[i], cell[i + 1])` in expansion order for a
   `Matrix` input. Reject a second positional input and reject `--baseline`.

On both `verify` and `diff`, prefix Git revisions on `--baseline` with `git:` (for example `git:HEAD~1` or `git:main`)
so branch or tag names never collide with filesystem paths. An unprefixed `--baseline` value is always a filesystem path
(a `moyo.baseline/1` file, a bare `moyo.scene/1` file, an `.svg` file, a `moyo.variant/1` file, or a source module). Git
execution stays strictly inside `cli/` and never enters `lib/`. To resolve `git:<ref>`:

1. Select the entry file from the current input's canonical path (or the referenced `drawing` or `matrix` entry of a
   saved `Variant`).
2. Locate the enclosing repository from the entry file's directory (`git rev-parse --show-toplevel`), not the current
   working directory, and compute the entry's POSIX path relative to the repository root.
3. Resolve `<ref>` once with `git rev-parse --verify --end-of-options <ref>^{commit}`. Use the full commit ID in the
   repository's object format. If the repository or revision is missing, the entry is outside the repository, or its
   path is absent from that commit, fail with exit code `2` (`missing-baseline`).
4. Extract that commit's tree into a fresh private temporary directory without modifying the working tree, the Git
   index, or `.git/worktrees` (for example with `git read-tree` using a temporary `GIT_INDEX_FILE` followed by
   `git checkout-index`, avoiding `git archive` so `export-ignore` cannot omit files). Remove the temporary directory on
   exit or cancellation.
5. Load `.svg` baselines through `Derender` with no code execution. Load `.ts`, `.tsx`, `.js`, `.mjs`, and shebang
   baselines as host-authorized code strictly inside the temporary commit root. Resolve `moyo` and `moyo/*` through the
   CLI loader, and reject any relative import or symlink that escapes the temporary root. A missing historical import
   fails with exit code `2` (`module-load-error`) and never falls back to the working tree. For a `Matrix` with
   `--variant ID`, select `ID` at that commit. For a `Variant`, evaluate its saved effective inputs against the commit
   without applying candidate CLI `--set` or `--profile` overrides.

Repeatable `--lock TARGET` guards compare against side `A`. On `diff --sequence`, reject `Variant` locks and scoped
element locks (such as `front` or `front#cut_outline`) with exit code `2` (`invalid-input`) before rendering, because
adjacent cells have distinct IDs and cannot substitute for each other. Unscoped element locks (such as `#frame`) are
evaluated on each adjacent pair `(cell[i], cell[i + 1])`. Reject `--set` and `--profile` on `diff`.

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

On validation, operational, or cancellation failures (exit codes `2`, `6`, or `130`), stdout stays empty so shell
redirection such as `./copperplate > out.svg` never writes error text or JSON into the SVG file. Write the human
diagnostic to stderr. If canonical hashes cannot be certified because a projection is unresolved, `run` still emits the
rendered artifact (to stdout, `--output`, or `--save`), writes the `incomplete-render` diagnostic to stderr, and exits
with code `3`.

Use `#!/usr/bin/env -S moyo run` to write SVG to stdout, or `#!/usr/bin/env -S moyo run --save` to write `<stem>.svg`
beside the script.

### `mcp`

`mcp` starts the optional stateless MCP server over stdio. It rejects positional arguments and all flags except
`--help`.

## Output streams, diagnostics, and exit codes

The five machine commands (`render`, `inspect`, `verify`, `diff`, `derender`) write compact UTF-8 JSON to stdout ending
with a single newline `\n`. Machine output contains no ANSI terminal control codes and uses deterministic key order.

Every single-result JSON response from the five machine commands uses
`{"ok":true|false,"command":"<verb>","exitCode":N,"diagnostics":[...],...payload}`. On exit code `0`, `ok` is `true` and
`diagnostics` is `[]` (or non-fatal advisories such as `repair-rejected`). On domain failure exits (`3`, `4`, and `5`),
`ok` is `false` and the response retains the full domain payload (`findings`, `setFindings`, `uncertifiedChecks`,
`patched`, `variant`, or `diff`) alongside `diagnostics`. On operational exits (`2`, `6`, and `130`), `ok` is `false`
with `diagnostics` and no artifact payload. Stderr receives the human-readable diagnostic summary.

Batch commands (`render --matrix`, `inspect --matrix`, `verify --matrix`, and `diff --sequence`) without `--jsonl` emit
one aggregate JSON object (also returned by MCP):
`{"ok":true|false,"command":"<verb>","exitCode":N,"items":[...],"summary":{"succeeded":S,"failed":F,"exitCode":N},"diagnostics":[...]}`.
`verify --matrix` also includes `setFindings`, `summary.setFailed` (count of `setFindings` with `status: "fail"`),
`summary.setIncomplete` (count of `setFindings` with `status: "needs-dom"`), and `patched` when `--fix` is set. `items`
holds one entry per expanded cell in expansion order (`index`, `variantId`, `ok`, `exitCode`, `diagnostics`, and the
cell payload) for `render`, `inspect`, and `verify`, or one entry per adjacent pair (`index`, `a`, `b`, `ok`,
`exitCode`, `diagnostics`, and `diff`) for `diff --sequence`. `summary.succeeded` counts items with `exitCode === 0`,
and `summary.failed` counts items with `exitCode !== 0`. Whole-set failures never inflate cell `summary.failed`. For
example, a two-cell assembly with two passing cells and one failing whole-set Check reports `succeeded: 2`, `failed: 0`,
`setFailed: 1`, `setIncomplete: 0`, `exitCode: 4`, and `ok: false`.

JSON Lines (`--jsonl`) is accepted on `render`, `inspect`, `verify`, and `diff`. It writes one complete compact JSON
object per line in sequence order: `{"type":"result","command":"...",...}` when an item has `exitCode === 0`, or
`{"type":"error","command":"...",...}` when an item has `exitCode !== 0`. Each item line retains the same `index`,
identity (`variantId`, or `a` and `b`), `ok`, `exitCode`, `diagnostics`, and full domain payload (`findings`, `diff`,
`output`, `provenance`, `variant`) as the aggregate JSON form. On `verify --matrix` with whole-set Checks, emit one
`{"type":"set","command":"verify","exitCode":N,"setFindings":[...]}` line after all cell lines and before `summary`. On
a top-level preflight failure before items execute, emit one
`{"type":"error","command":"...","exitCode":N,"diagnostics":[...]}` line followed by `summary` (`succeeded: 0`,
`failed: 1` for single-item commands or `failed: 0` for batch commands). The final line is always
`{"type":"summary","succeeded":S,"failed":F,"exitCode":C}` (plus `setFailed` and `setIncomplete` on `verify --matrix`),
where `C` matches the process exit code. For a successful single-document command, the final line is
`{"type":"summary","succeeded":1,"failed":0,"exitCode":0}`. In `--jsonl` mode, do not duplicate emitted error records on
stderr.

After batch execution, put the aggregate's top-level `diagnostics` array on the final `summary` line. Include each batch
diagnostic, such as `repair-rejected`, exactly once even when there is no `set` line. For `verify --matrix --fix`, also
include the aggregate `patched` value there. Keep item diagnostics on their item lines and preflight diagnostics on the
initial error line.

Each diagnostic entry uses `{"code":"...","detail":"..."}` with optional `target` and `source`
(`{"file","line","column"}`). Escape terminal control characters inside any document-supplied text written to stderr.

| Exit | Diagnostic codes                                                                                                                                                            |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 130  | `cancelled`                                                                                                                                                                 |
| 2    | `invalid-flag`, `invalid-input`, `invalid-query`, `unsupported-version`, `module-load-error`, `ambiguous-import`, `validation-error`, `missing-baseline`, `replay-mismatch` |
| 6    | `backend-unavailable`, `input-read-error`, `output-exists`, `output-collision`, `output-error`                                                                              |
| 5    | `lock-violation`                                                                                                                                                            |
| 4    | `policy-failure`                                                                                                                                                            |
| 3    | `needs-dom`, `incomplete-verification`, `incomplete-diff`, `incomplete-render`, `incomplete-proof`                                                                          |

`repair-rejected` is an advisory diagnostic attached when `verify --fix` discards a conflicting or failing combined
candidate. It does not change the exit code of the unpatched state.

When multiple outcomes occur (including across a partial batch and whole-set Checks), return the first applicable exit
code in this precedence order:

| Exit | Outcome                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 130  | `SIGINT` or `SIGTERM` cancellation                                                                                                                     |
| 2    | Invalid flag, invalid input, missing baseline, or replay mismatch                                                                                      |
| 6    | Unavailable backend or file input or output error                                                                                                      |
| 5    | `Lock` violation on `verify` or `diff`                                                                                                                 |
| 4    | `Policy` or `Check` failure on `verify` (including `setFindings`)                                                                                      |
| 3    | Incomplete verification, `incomplete` `SemanticDiff`, uncertified single-cell whole-set Check, `incomplete-render`, `incomplete-proof`, or `needs-dom` |
| 0    | Success (including `inspect` with unknown bounds, and `diff` verdicts `identical`, `style-only`, or `geometry-changed` with no `Lock` violation)       |

`SIGINT` and `SIGTERM` mark the command cancelled. Cancellation keeps already-installed files in a batch, skips
installing pending output files, removes temporary files, and exits with code `130` (matching `summary.exitCode`).
Browser-only DOM enrichment runs in Playwright or `iris`. `inspect` can report unknown bounds and succeed with exit code
`0`. `verify` cannot certify a required unknown measurement.

## File writes and batch safety

Machine commands write files only when `--output` is given. `run` writes files only when `--output` or `--save` is
given.

`--jsonl` leaves the file format unchanged. For a JSON report file, write the same single or aggregate JSON object and
final newline that the command emits without `--jsonl`. For example,
`diff box.tsx --sequence --jsonl --output report.json` writes one aggregate object to the file and one line per pair
followed by the summary to stdout.

| Invocation                      | Contents written to `--output`                            | Written on exit codes                                           |
| ------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------- |
| `render` (single)               | Rendered `.svg`, `.png`, or `.pdf` artifact               | `0`, `3` (not `--proof`)                                        |
| `render --matrix`               | Directory containing the installed cell artifacts         | Per cell, `0` or `3` without `--proof`, only `0` with `--proof` |
| `derender`                      | Formatted `.tsx` source text                              | `0`                                                             |
| `inspect` (single `snapshot`)   | Raw `moyo.baseline/1` JSON (no stdout wrapper)            | `0`                                                             |
| `inspect` (all other forms)     | JSON report (single or batch aggregate)                   | `0`                                                             |
| `verify --fix` (single)         | Raw `moyo.variant/1` JSON (only when `patched` is `true`) | `0`, `4`                                                        |
| `verify --matrix --fix`         | Rejected in Phase 1 (exit code `2`, `invalid-flag`)       | None                                                            |
| `verify` (without `--fix`)      | JSON report (single or batch aggregate)                   | `0`, `3`, `4`, `5`                                              |
| `diff` (single or `--sequence`) | JSON report (including `incomplete` pairs)                | `0`, `3`, `5`                                                   |

Resolve real paths for existing files and refuse to overwrite any source input, imported local module, `Variant`,
`--baseline`, `--checks`, or `--policy` file, even when `--overwrite` is set (exit code `6`, `output-error`).

If a non-source destination already exists, fail with exit code `6` (`output-exists`) unless `--overwrite` is set.

Write complete bytes to a temporary file inside the destination directory and flush its contents before installation.
Install with a no-clobber link by default, or an atomic rename when `--overwrite` is set. Remove temporary files on
failure or cancellation so an incomplete file is never installed. Emit success JSON on stdout only after file
installation completes.

For `render --matrix --output DIR`, `DIR` must already exist as a directory. If it is absent or is not a directory, fail
with exit code `6` (`output-error`). Preflight every destination before writing any file. Encode each `variantId` into
one portable filename component by keeping ASCII `[A-Za-z0-9._%-]` unchanged (so default percent-encoded IDs from
[Matrix expansion models](matrix.md#matrix-expansion-models) are not double-encoded) and percent-encoding every other
UTF-8 byte as lowercase `%xx`, then append `.<ext>`. Measure the full UTF-8 byte length of `<encoded>.<ext>` against
`min(255, NAME_MAX)` for `DIR` (using `255` when `NAME_MAX` is unavailable). If any filename exceeds that limit, fail
during preflight with exit code `6` (`output-error`) before installing any file, reporting the original `variantId`, its
encoded byte length, and the limit so the author can supply a shorter `variantId(ctx)`. Also reject `.`, `..`, trailing
dots or spaces, Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1` through `COM9`, and `LPT1` through
`LPT9`, case-insensitive, with or without an extension), paths outside `DIR`, and case-insensitive collisions across
cells (including any collision involving literal `%` in custom IDs) with exit code `6` (`output-collision`). Always
preserve the original `variantId` in every JSON and JSON Lines record. Report each written file and each failure in cell
order. Keep already-installed files on a partial batch, and return the exit code from the precedence table above (for
example `130` for cancellation after installing the first file, `2` for a later validation failure, and `6` only when an
output or backend error is the highest-precedence failure).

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

Each MCP tool call and each `git:` baseline load runs in an isolated module-loading scope on both `Node 26+` and `Bun`.
Neither runtime reuses a cached ESM module from an earlier MCP call or from the candidate tree for any `Drawing`,
`Matrix`, `--policy` module, or transitive local import. A second MCP call after editing a local imported helper must
match a fresh CLI invocation in geometry, `Findings`, `Provenance`, and source fingerprints (for example by running each
module-loading call in a fresh worker or propagating a monotonic invocation query token across all relative imports.
Worker isolation also lets long-lived MCP processes reclaim replaced module graphs).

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

Each tool schema maps CLI flags 1:1 to JSON properties, with these stdio transport exceptions:

- Single-word flags keep their exact lowercase names. Repeatable `--set` maps to a `set` object, repeatable `--lock`
  maps to `lock` (string array), repeatable `--checks` maps to `checks` (string array of `moyo.checks/1` paths), and
  valueless switches map to booleans.
- Reject `input: "-"` (and `inputA: "-"` or `inputB: "-"`) before reading standard input, returning `ok: false`,
  `exitCode: 2`, and `invalid-input` without disturbing the JSON-RPC stream. Subsequent requests remain readable and
  receive their own responses.
- Omit `jsonl`, `help`, and `version` from every MCP tool schema. Reject them with `exitCode: 2` (`invalid-flag`). Batch
  calls return the aggregate JSON object above inside one JSON-RPC tool response.
- For `diff`, accept exactly one of three forms: two inputs (`{"inputA","inputB"}`), baseline (`{"input","baseline"}`),
  or sequence (`{"input","sequence":true}`). Reject missing or mixed forms with `exitCode: 2` (`invalid-flag`) before
  loading modules.

Stdout carries strictly MCP JSON-RPC frames. Send human diagnostics to stderr only. Tools return the same structured
JSON payload and `diagnostics` array as the CLI, including full `findings`, `setFindings`, `uncertifiedChecks`, or
`SemanticDiff` payloads on exit codes `3`, `4`, and `5`. Binary `png` and `pdf` formats still require `output`.

| Tool       | Arguments                                       | Success             | Example error                                         |
| ---------- | ----------------------------------------------- | ------------------- | ----------------------------------------------------- |
| `render`   | `{"input":"copperplate.tsx"}`                   | `svg`, `provenance` | `backend-unavailable` for a requested missing encoder |
| `inspect`  | `{"input":"sheet.tsx","query":"inventory"}`     | Physical inventory  | `invalid-query` for a malformed query                 |
| `verify`   | `{"input":"sheet.tsx","policy":"print"}`        | Checks and Findings | `needs-dom` for an unresolved required bound          |
| `diff`     | `{"inputA":"a.tsx","inputB":"b.tsx"}`           | `SemanticDiff`      | `invalid-flag` for mixing `input` and `inputA`        |
| `diff`     | `{"input":"sheet.tsx","baseline":"prior.json"}` | `SemanticDiff`      | `missing-baseline` for an absent reference            |
| `derender` | `{"input":"classic.svg","target":"#ZIGZ"}`      | `tsx`               | `invalid-input` for `input: "-"` or missing target    |
