---
state: active
created: 2026-12-17
updated: 2026-12-24
---

# CLI specification

This document specifies the `sumi` command-line executable (`cli/`), the `svgx` script runner, and the stateless stdio
MCP adapter (`mcp`). Top-level boundaries and naming live in the [Sumi specification](../spec.md). Core SVG rules live
in the [Drawing specification](drawing.md). Variation models live in the [Matrix specification](matrix.md). Measurement,
verification, `Lock`, `SemanticDiff`, and wire payloads live in the [Protocol specification](protocol.md). See
[entry files](authoring.md#entry-files) and [named Style edits](authoring.md#named-style).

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

| Command                       | Accepted flags                                                                                                                                                         | Success on stdout                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `sumi render INPUT`           | `--format`, `--output`, `--overwrite`, `--variant`, `--matrix`, `--set`, `--style`, `--profile`, `--proof`, `--paper`, `--crop`, `--precision`, `--jsonl`              | JSON with inline `svg` (when `--output` is absent) or `output`, `provenance`, and optional `proof` |
| `sumi inspect INPUT [QUERY]`  | `--variant`, `--matrix`, `--set`, `--style`, `--profile`, `--precision`, `--output`, `--overwrite`, `--jsonl`                                                          | JSON for `brief` (default), a section, selector, predicate call or structured path query           |
| `sumi verify INPUT`           | `--policy`, `--checks`, `--lock`, `--baseline`, `--fix`, `--variant`, `--matrix`, `--set`, `--style`, `--profile`, `--precision`, `--output`, `--overwrite`, `--jsonl` | JSON report with effective checks, `findings`, optional `relaxedFrom`, and optional `variant`      |
| `sumi diff INPUT_A [INPUT_B]` | `--baseline`, `--sequence`, `--lock`, `--output`, `--overwrite`, `--jsonl`                                                                                             | JSON wrapping `SemanticDiff` (`sumi.diff/1`)                                                       |
| `sumi derender INPUT`         | `--target`, `--keep`, `--output`, `--overwrite`                                                                                                                        | JSON with inline `tsx` (when `--output` is absent) or `output`                                     |
| `svgx INPUT`                  | `--save`, `--output`, `--overwrite`, `--format`, `--variant`, `--set`, `--style`, `--profile`, `--precision`                                                           | Raw formatted SVG bytes, or empty stdout with `--save` or `--output`                               |
| `sumi mcp`                    | None                                                                                                                                                                   | Stateless JSON-RPC 2.0 MCP frames over stdio                                                       |
| `sumi --help`                 | None                                                                                                                                                                   | Plain-text usage summary                                                                           |
| `sumi COMMAND --help`         | None                                                                                                                                                                   | Plain-text usage summary for one command                                                           |
| `svgx --version`              | None                                                                                                                                                                   | Plain-text package version string                                                                  |
| `sumi --version`              | None                                                                                                                                                                   | JSON with `version`, `runtime`, `contracts`, and `dependencies`                                    |

The first five commands (`render`, `inspect`, `verify`, `diff`, `derender`) form the machine and MCP surface. `svgx` is
the raw-output and shebang command and does not appear in MCP. `mcp` is the stdio transport adapter.

On `render`, `inspect`, `verify`, and `svgx`, you can omit the positional `INPUT` and pass `--variant FILE.json` to load
a saved `Variant`. `sumi --help` and `sumi COMMAND --help` reject extra arguments, write plain text to stdout, and exit
with code `0`. `sumi --version` rejects extra arguments, spawns no subprocesses, and prints static JSON containing
`version`, `runtime` (`node` or `bun`), `contracts` (all supported schema versions: `sumi.scene/1`, `sumi.baseline/1`,
`sumi.variant/1`, `sumi.checks/1`, `sumi.diff/1`, `sumi.feedback/1`, `sumi.overlay/1`, `sumi.attention/1`), and
`dependencies`. `svgx --version` prints the plain package version string.

## Invocation and input kinds

Flags use long `--name` syntax. A value-taking flag accepts `--name value` or `--name=value`. A valueless switch takes
no value and rejects `=value`. Pass flags anywhere before `--`. After `--`, the parser treats every remaining token as a
positional operand so paths or queries that start with `-` remain valid. Reject unknown flags, missing values, extra
positional arguments, and duplicate non-repeatable flags with exit code `2`.

Only `--set`, `--style`, `--lock`, and `--checks` are repeatable. `--set k=v` rejects duplicate keys. Every other flag
can appear at most once. Commands never request interactive input.

The CLI accepts `-` for standard input only as `INPUT` on `derender -`, because its input is always SVG. Reject `-` as
an input on every other command. Reject `-` as an `--output` destination.

The CLI dispatches input kinds by these explicit rules:

1. `.svg` (case-insensitive): Always route to the untrusted `Derender` path under W3C SVG2 secure static mode
   (`reopened-svg` stage), regardless of file content. Accept `.svg` on `inspect`, `verify`, `diff`, and `derender`.
   Reject `.svg` on `render` and `svgx` with exit code `2`. Reject `--set`, `--style`, `--profile`, `--variant`,
   `--matrix`, `--proof`, and `--fix` on `.svg` inputs with exit code `2`.
2. `.json` (case-insensitive): Decode through `core`'s strict JSON `codec` using `schemaVersion` without executing code.
   Accept `sumi.variant/1` (`Variant`) where a `Variant` is permitted (as `INPUT`, `--variant FILE.json`, or
   `--baseline`). Accept `sumi.baseline/1` and bare `sumi.scene/1` (`SceneSnapshot`) on `--baseline` only. Accept
   `sumi.checks/1` on `--checks` only. Reject misplaced record kinds, unknown JSON shapes, unknown keys, or unsupported
   `schemaVersion` values with exit code `2`.
3. `.svgx`, `.ts`, `.tsx`, `.js`, and `.mjs` (case-insensitive): Load as host-authorized executable code. Distinguish a
   `Drawing` ([static document](drawing.md#tsx-runtime-and-vnode-tree) or `SVG(...)`) from a `Matrix` (`matrix(...)`) by
   its runtime descriptor. Never infer a `Matrix` cell or module kind from a filename suffix.
4. Extensionless files with an `svgx` shebang: If an extensionless file starts with a first line matching
   `^#!.*\bsvgx\b`, load it as host-authorized TSX with the hashbang line handled under standard ECMAScript syntax. This
   enables executable extensionless scripts across `svgx`, `render`, `inspect`, `verify`, and `diff`. Reject
   extensionless files without a matching first line with exit code `2`. See [Entry files](authoring.md#entry-files) for
   SVGX imports, implicit default exports, and type checks.

Resolve CLI file paths relative to the current working directory. Inside a saved `Variant`, resolve its referenced
`drawing` or `matrix` path relative to the `Variant` file per
[Variant and Provenance](matrix.md#variant-and-provenance). Reject paths that contain null bytes.

When writing `Provenance`, resolve the original `drawing` or `matrix` entry to its canonical path. Store its normalized
POSIX path (`/` separators) relative to the destination file's parent directory. For inline results without a
destination file, use the current working directory. If no relative path exists, fail with exit code `6`
(`output-error`) before writing. Only a `Variant` repeats the same path at the top level. A `sumi.baseline/1` file
stores the source path only inside `provenance`. Rebasing a path must preserve its resolved source and both
[input fingerprints](matrix.md#input-fingerprints).

## Command contracts

### Shared selection and override flags

For `render`, `inspect`, `verify`, and `svgx`, determine the scope in two steps. All selection errors exit with code
`2`.

1. Before loading modules, reject conflicting flags (`invalid-flag`). These include `--variant` with `--matrix`, either
   selector on `inspect INPUT matrix`, and `--output` with `verify --matrix --fix`. A positional saved `Variant` already
   selects one document. Reject either selector with that input (`invalid-input`). Without a positional input,
   `--variant` requires a saved `Variant` file. On `inspect`, one positional operand always means `INPUT`. To query a
   saved Variant beyond `brief`, use `sumi inspect FILE.json QUERY`. Reject `--set` and `--profile` on the metadata-only
   `inspect INPUT matrix` query.
2. After loading a source module, use its descriptor to validate the selection before rendering (`invalid-input`). A
   `Drawing` accepts neither selector. The metadata query `inspect INPUT matrix` requires a `Matrix` and selects no
   cells. For all other queries and commands in this group, a `Matrix` requires `--variant ID` for one cell or
   `--matrix` for all cells. `svgx` accepts only one document.

Decode `--set k=v` against the target `Param` schema, including JSON for custom `Paper` objects. Reject duplicate keys,
unknown Params or Profiles, and invalid values with exit code `2`. On `--matrix`, each override must be valid for every
selected cell. Apply CLI overrides last. On `render --proof`, reserve `--profile` for the review appearance.

Use `--style ink=navy` for an editable Style field. Reject unknown or duplicate fields. Supply compound Params as JSON
arrays, for example `--set 'origin=[12,15]'`. A ratio also accepts `--set aspect=16:9`. In extensionless scripts, the
[last expression](authoring.md#entry-files) supplies the Drawing when the script has no default export.

Use `--set landscape=true` or `--set landscape=false` for a boolean. Pass enum choices and Paper preset names as exact
strings, such as `--set position=left` and `--set paper=a6`. For a custom Paper, quote the complete argument in the
shell, for example `--set 'paper={"width":90,"height":50,"unit":"mm","name":"label"}'`.

For any saved Variant, first [replay](matrix.md#replay) the original at its saved precision. This includes a Variant
used as a baseline. If the recorded evidence differs or cannot be reproduced, return `replay-mismatch` (exit `2`) before
edits or output. Keep schema, input and module errors distinct. Apply `--set`, `--style`, `--profile`, and `--precision`
only after replay. Without `--precision`, retain the saved value.

### `render`

Use the same `--precision` for render, inspect and verify on source input when comparing evidence. The default is 4.
Replay checks the saved precision before applying any requested changes. Precision does not change source discovery or a
metadata-only query. A failed Proof identifies an element with unknown ink bounds or a known collision and the reserved
region, when available.

`render` builds a `Drawing`, one `Matrix` cell (`--variant ID`), all `Matrix` cells (`--matrix`), or a saved `Variant`.

`--format` accepts `svg`, `png`, or `pdf`. Infer it from a recognized output file suffix if omitted. Reject a
conflicting file suffix with exit code `2`. Ignore directory suffixes on `--matrix`. The default is `svg`.

The `png` and `pdf` formats require `--output` (a directory when `--matrix` is set). The `png` encoder uses optional
host `rsvg-convert` (`librsvg`). The current CLI ships without the optional Rust/Wasm PDF encoder. If a requested
encoder is absent, return exit code `6` with code `backend-unavailable`.

`--precision N` sets decimal places for SVG serialization and canonical hashes (`0` through `100`, integer, default `4`
for a new render).

For SVG, use the [`exportSVG` result](drawing.md#svg-formatting) unchanged. For the same resolved document and
precision, the decoded `svg` string, the SVG file, and the raw SVG from `svgx` have identical UTF-8 bytes, including the
final newline.

For a complete render, include `complete: true` and `provenance` in stdout JSON. Without `--output`, include inline
`svg`. With `--output`, report the installed file's `output` and `bytes` and omit inline `svg`.

If either projection remains unresolved, withhold both [canonical hashes](matrix.md#canonical-hashes). On an ordinary
`render` without `--proof`, emit the artifact as above, set `complete: false` and `provenance: null`, attach diagnostic
`incomplete-render` (or `needs-dom`), and exit with code `3`. On `render --proof`, if either clean digest,
`printedStyleHash`, or required mark clearance is unresolved, return code `3` with `incomplete-proof` (or `needs-dom`).
Set `complete: false`. Retain the clean Provenance if available, otherwise return `provenance: null`. If a known overlap
or insufficient space makes the layout invalid, return `validation-error` (exit `2`). In either case, leave the
destination untouched and omit `svg`, `proof`, `output`, and `bytes`. Apply these rules independently to each Matrix
cell. Continue to install complete Proofs for other cells on exit `3`.

`--proof` prepares fiducials and the `M1 <key>` tag per [Proof registration](drawing.md#proof-registration). With
`--proof`, `--profile` selects the review appearance only while the clean `Profile` and `Provenance` remain unchanged.
Include the proof registration record for each completed Proof in stdout JSON, including when writing to `--output`.

Use `render INPUT --proof --paper=a3` to center an A4 Drawing at full scale on A3. Supply a Paper preset name. The
original sheet, including its bleed, must leave at least 6 mm on all sides. This option requires `--proof`. MCP accepts
the preset name in `paper`. Use `--set=paper=...` to change a Drawing parameter named `paper`.

For example, print the [Copperplate guides](../examples/copperplate.svgx) in black and gray on A5.

```sh
sumi render doc/examples/copperplate.svgx --proof --profile=print --paper=a5 --output=proof.svg
```

The 90 × 60 mm Drawing stays at full scale. The top-left marker is 4 mm from each paper edge, or (−25, −71) mm from the
original trim origin. Print at actual size. Changing only `--paper` keeps the same `M1` tag. When comparing tags, keep
the same output directory because the source path in Provenance is relative to it.

Use `--crop x,y,width,height[,zoom]` for a detail view. Specify the rectangle in document millimeters from the trim
origin. Width, height, and zoom must be positive. Zoom defaults to 1. For example, `--crop=10,20,5,4,8` shows a 5 × 4 mm
area at 8× on a 40 × 32 mm viewport. Retain the original sheet viewport inside the detail view. For a Drawing made with
Derender, preserve the screened SVG in its pixel viewport and keep metadata at the document root. Return `crop` with
these five values and the original Provenance. This applies to SVG and PNG, including Matrix cells. Proof registration
needs the full sheet, so reject `--proof` with `--crop`. MCP accepts the same string in `crop`.

Keep extra PNG and PDF controls (such as DPI, imposition, and embedded label fonts) in the `@elifba/sumi/export` library
API. Reject `--embed`.

### `inspect`

`inspect` queries a rendered tree, an external `.svg` file, or a `Matrix` definition. When you omit `QUERY`, it defaults
to `brief`.

Accepted sections are `brief` (concise summary of roughly 300 tokens), `inputs` (declared Param and Style schemas,
effective values, active Profile, available Profiles, rules, and Handle descriptors without solver functions), `anchors`
(`<Repeat>` run summaries), `nodes` (expanded subtree with `NodeMeta` and boxes), `meta` (document metadata and
`Provenance`), `matrix` (axis metadata routed directly to `matrix` without calling `Scene`), `excluded` (excluded Matrix
or Drawing combinations and their reasons), `inventory` (plotter, laser, and print profiles in millimeters), and
`snapshot` (full-precision `SceneSnapshot` `sumi.scene/1` paired with its `Provenance` when available).

Two additional queries expose [Drawing documentation](authoring.md#drawing-documentation) through the CLI and MCP.

- `inspect FILE preamble` reads only the named file. It parses a direct `export const doc` without executing the module
  or loading imports. The result is `null` if absent, or `{ file, line, text, definitions }`. Computed values,
  selections and overrides are invalid. This works for shared modules without a default export.
- `inspect INPUT doc` returns `{ modules, entries }`. Each item in `modules` is a preamble for one loaded local module.
  Apply it only to that file. The `entries` array comes from [scene.doc](protocol.md#scene-documentation). Use
  `inspect INPUT 'doc(#left/#dot)'` to select an exact occurrence and its enclosing scopes. This query runs Drawing
  modules and requires host authorization. For an SVG, `modules` is empty and `_:doc` is untrusted data.

For a single document, `inspect INPUT meta` includes the [coordinate transforms](drawing.md#canvas-paper-and-margin) in
`canvas`. The `brief` summary identifies the input, selected cell when applicable, source and input fingerprints, unit,
scale, origin, positioned boxes, and input counts (`params`, `style`, `profiles`, `handles`). Use the section names
below to expand its counts.

- `inputs` returns declared `params` and `style` schemas with effective values, active `profile`, `profiles`, `rules`,
  and `handles` (`mode: "vary" | "solve"` plus `vary` parameter names). It omits expressions and solver functions.
- `nodes` returns the full list. `nodes(#Guides)` returns matching occurrences and their descendants in document order,
  once per occurrence. Named descendants can have independent IDs.
- `anchors` returns named occurrence keys. Consecutive numbered keys form a record with `first`, `last`, and `count`.
  This summarizes names only. Use `anchors(#Guides)` for the individual keys in a subtree.
- `unresolved` lists keys with an unknown geometry, stroke, or ink bound. Use `unresolved(#Guides)` to narrow the list.
- `findings` returns the declared Checks and their results. The summary counts evaluated, failed, unresolved and
  uncertified Checks. Only scene Checks from the Drawing and its declared Policy run here. Use `verify` to apply
  external requirements and `verify --matrix` to certify whole-set Checks.

Pass one target from a Finding, preview, or node list to `trace(#frame)` or `trace(#copy/#arch)` to get its snapshot
node and ancestor chain. `trace` resolves an exact occurrence `stableKey` first and then falls back to a unique selector
match. Bare `#id` selectors in other queries match all instances. `trace` includes placement references, transforms,
physical measurements, and available source locations. If a geometric stroke names a declared Param, `binding` reports
its name, declaration, and effective value. A locked stroke cannot be changed through Style. Use the Param for a trial
edit. `trace` reports only explicit bindings and source locations. It does not infer authority to edit or prove that an
observed `sensitivity` effect comes from a direct binding.

`inspect INPUT matrix` reports the Matrix `kind`, pre-exclusion cell `limit`, `axes`, `rules` with their `targets`, and
`cells` in expansion order. Each cell lists the original `row`, `variantId`, and `renderOrderIndex`. Include
`sharedSummary` when supplied. This query does not run Rule patches, render a Drawing, or dump excluded rows.

`inspect INPUT excluded [--set NAME=VALUE] [--profile NAME]` reports excluded combinations and their reasons for a
Matrix or evaluates `exclude` for a parametric Drawing. With filters on a Matrix, it returns both matching `included`
variant IDs and matching `excluded` `{ row, reason }` entries. Reject `--matrix`, `--variant`, and `--style` on
`excluded`.

`inspect INPUT inventory` returns the [physical inventory](protocol.md#spatial-predicates-and-physical-inventory) from
`scene.inventory()`. An `"incomplete"` measurement does not change the exit code.

On a single document, `inspect INPUT snapshot` emits `snapshot` (`sumi.scene/1`) and `provenance` from the same render.
Use `provenance: null` for an external `.svg` or incomplete render. With `--output FILE.json`, write only
`{"schemaVersion":"sumi.baseline/1","snapshot":...,"provenance":...}` to the file. Report `output` and `bytes` on stdout
and omit the inline snapshot.

On `--baseline`, strictly decode the wrapper, the `sumi.scene/1` snapshot, and any non-null `Provenance`. Require both
`sourceSha256` and `inputsSha256` in each part of a non-null pair. Compare each fingerprint across the pair before
passing the two parts separately to `audit`. Reject a missing or mismatched fingerprint with exit code `2`
(`invalid-input`). The same source can produce different geometry with different Params. A bare snapshot or a baseline
with `provenance: null` supports `diff` without a Lock. If a requested Lock lacks Provenance or required digests, fail
with exit code `2` (`missing-baseline`).

`inspect INPUT --matrix [QUERY]` runs a scene query on every expanded cell in expansion order. For `snapshot`, each item
contains its own pair. The aggregate report is not a single-document baseline.

For selectors, treat a dot after `#` literally (`#ZIGZ.DOWN`). A leading dot selects a class (`.angle`). An asterisk
matches zero or more characters within one ID (`#*_rib`, `#slant-row-*`). Accept exact occurrence paths such as
`/svg/path[0]` and `#Squares/path[0]`. Empty matches return `[]` in JSON.

Accepted predicate calls are `distance`, `pitch`, `contains`, `overlaps`, `occluded`, `aligned`, `spacing`, and
`clearance`. Pass comma-separated selectors, finite numeric literals, axis tokens (`x` or `y`), box tokens (`inner`,
`trim`, or `bleed`), or `basis` tokens (`centerline` or `ink`). Because XML `NCName` values cannot contain `#`, `,`,
`(`, `)`, or whitespace, unquoted selectors stay unambiguous. Reject nested calls and unknown tokens with exit code `2`
(`invalid-query`).

Use `recover(.guide,x)` to measure a proposed [equal spacing rule](matrix.md#recover-equal-spacing). The result includes
`axis`, `span`, `pitch`, and `members` with their center positions and residuals. The query leaves the choice of fixed
count or pitch to the author.

For a parametric Drawing, a saved Variant, or each selected Matrix cell, use these queries to compare trial renders with
the effective input after overrides. Each trial changes one numeric Param and keeps the other values fixed. The result
lists `param`, `base`, `value`, `geometryChanged`, `styleChanged`, root geometry and ink bounds in millimeters, and
`boundsKind`. The two change flags compare hashes. They describe observations and cannot establish a binding. Each trial
lists `newFailures` by comparison with the original failing Finding IDs, `unresolved` Check IDs and any whole-set
`uncertifiedChecks`. Inspect the baseline with `findings` for pre-existing failures.

- `sensitivity()` advances each variable numeric Param by its declared step. The default step is 1 for integers and 1%
  of the larger of 1 and the absolute value otherwise. Stop at the upper bound. At that bound, step down instead. Use
  `sensitivity(frameWidth)` for a single Param. For discrete numeric choices, use the next larger value or the next
  smaller one at the maximum. Skip a Param with only one choice.
- `scan(nib, 3..6, 0.5)` tests evenly spaced values in ascending order. Include the upper bound if a step reaches it.
  Require a positive step and valid Param values. For a discrete Param, use the declared value if an intermediate step
  differs only by floating-point roundoff.

Each query requires 1 to 1000 trials per input. The geometric [sweep](drawing.md#two-dimensional-geometry) is
independent.

Quote shell queries that contain globs or brackets. For example, `sumi inspect sheet.tsx 'clearance(#frame,trim)'` maps
to MCP `inspect` with `{"input":"sheet.tsx","query":"clearance(#frame,trim)"}`. Likewise,
`sumi inspect sheet.tsx '#Squares/path[0]'` maps to `{"input":"sheet.tsx","query":"#Squares/path[0]"}`.

An inspection that contains unknown bounds still exits with code `0`.

#### Path queries

Pass one JSON object as the CLI `QUERY` argument. In MCP, pass the object directly as `query`. Both forms call
[`scene.inspectPath`](protocol.md#placed-paths). For example, this request previews a 2 mm lift of the crown in
[Bézier](../examples/bezier.svgx).

```json
{
  "input": "doc/examples/bezier.svgx",
  "query": { "op": "move", "stableKey": "#arch", "where": "top", "by": { "x": 0, "y": -2 } }
}
```

Use the exact `stableKey` of a path from `nodes`. Include the zero-based `subpath` for a compound path. Coordinates and
displacements use `{ "x": 0, "y": 0 }` in document millimeters. Supply one `where` selector. Use `"top"`, `"bottom"`,
`"left"` or `"right"` for a unique extreme, `{ "edge": 2, "t": 0.5 }` for a parameter, `{ "fraction": 0.5 }` for half
the length or `{ "distance": 5 }` for a fixed distance. Omit `edge` only for a single edge. Use `t` and `fraction` in
the range 0 to 1. Use a nonnegative distance. For `pull`, choose a point inside a Bézier edge. Its parameter and path
fraction must be strictly between 0 and 1, and its distance must be positive. The MCP schema advertises these bounds.
Geometry checks the selected edge and the total length.

| `op`      | Additional fields                                      | Result                                                                                                                                                                               |
| --------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `at`      | `where`, optional `other`                              | A `location`. For another placement key, also return its `corresponding` location on the same subpath.                                                                               |
| `nearest` | `point`                                                | All equally near `locations` in traversal order.                                                                                                                                     |
| `ticks`   | Positive `step` and `length`                           | Up to 1000 normal `lines` at fixed distances along the path.                                                                                                                         |
| `contact` | `where`, `other`, optional `otherSubpath` and `offset` | The selected `location` and nearest `contacts` on the other path after the optional translation. Each includes `distance`, `angle` and `turn` in degrees for the two angular values. |
| `move`    | `where`, `by`                                          | Insert a node if necessary and move it with its cubic controls.                                                                                                                      |
| `pull`    | `where`, `by`                                          | Move an interior point of a Bézier while keeping the endpoints and edge count.                                                                                                       |
| `control` | `node`, `side`, `by`, optional `mode`                  | Move the `in` or `out` control of a zero-based node. Use `cusp` (default), `smooth` or `symmetric`.                                                                                  |

The result includes `op`, `stableKey` and `subpath`. A location gives `edge`, `t`, `point`, and the 1 mm lines `tangent`
and `normal`. An undefined direction gives two null lines. A contact requires both directions. When an entire interval
ties, `locations` or `contacts` is `null`.

The last three operations return a preview with `affected` occurrence keys, `beforeBounds` and `afterBounds` bounds,
`closed` and the resulting `edges`. Each [edge](drawing.md#locations-and-nodes) retains its Bézier degree. Read
`curve.kind` as `quadratic`, `cubic` or `arc`. A straight edge has `curve: null`. No operation changes the input or
grants permission to edit it. Reject unknown fields, ambiguous selectors, invalid geometry and work above the limit with
`invalid-query`.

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

Repeatable `--checks FILE.json` loads strictly data-only `sumi.checks/1` files per
[Policy, Check, and Finding](protocol.md#policy-check-and-finding) without executing code. Reject duplicate Check IDs
within a file, across repeated `--checks` files, or colliding with any active `Policy` or drawing-local `Check` ID with
exit code `2` (`invalid-input`).

On `verify --matrix`, after evaluating every expanded cell, `audit` runs each whole-set Check (`scope: "matrix"`) once
across all expanded cells in expansion order and places its results in `setFindings`. A failing whole-set Check returns
exit code `4` even when every individual cell passes. On a single-cell invocation (`--variant ID` or a saved cell
`Variant`), if the `Matrix`'s effective `Policy` includes one or more `scope: "matrix"` Checks, list their IDs in
`uncertifiedChecks`, emit diagnostic `incomplete-verification`, and return exit code `3` unless a higher-precedence exit
code applies.

Repeatable `--lock TARGET` requires `--baseline`. Without it, fail with exit code `2` (`missing-baseline`). Reject
`--baseline` without a Lock on `verify` (`invalid-flag`). Use [diff](#diff) for an unguarded comparison.

For a Lock on one document, use one baseline document. For a selected cell and a Matrix source baseline, select the same
`variantId`. For `verify --matrix --lock TARGET`, require a Matrix source baseline (file or `git:`) and
[scoped element or Variant Locks](protocol.md#lock). Match cells by original ID, independent of order. Never apply one
snapshot to multiple cells. If the reference cannot establish a requested Lock, return `missing-baseline`. If the
reference establishes the Lock and the candidate lost its target, report `lock-violation` (exit `5`).

For each document with active Locks, include `lockViolations` in the verification report. Use the same records as
[Semantic Diff](protocol.md#semantic-diff). If a protected cell is absent from the candidate Matrix, report its ID in
the batch diagnostics. Keep the candidate's expansion order and cell counts.

`--fix` collects `safe: true` patches in Finding order, then suggestion order. Resolve conflicts by input owner under
[Policy, Check, and Finding](protocol.md#policy-check-and-finding). Apply compatible patches together in memory. Require
a complete final verification and all four repair invariants before returning or writing a repaired Variant. If
`uncertifiedChecks` is nonempty, a single cell cannot establish this proof. Keep the original state and report the
missing coverage. Use `verify INPUT --matrix --fix` to evaluate the repair with all cells present.

- If at least one candidate patch applies and the combined proof passes, set `patched: true`. Return `findings`,
  `setFindings` when applicable, and `exitCode` for the final state. A measurable partial improvement can still leave a
  Check failing with exit code `4`. For a single document, emit the repaired `variant` even for a bare Drawing. With
  `--output`, rebase the source path and write the same [Variant](matrix.md#variant-and-provenance) object to the file.
- If no candidate patch exists, patches conflict, or the combined proof fails, set `patched: false`, omit `variant`, and
  write no `--output` file (preserving any existing destination even when `--overwrite` is set). When a candidate
  combination failed, attach diagnostic `repair-rejected` explaining why. Return `findings`, `setFindings`, and
  `exitCode` for the original unpatched state.

For `verify INPUT --matrix --fix`, read the repaired cells from stdout JSON or JSON Lines. Each item preserves its
original `variantId`. Only cells whose effective inputs changed after a successful combined proof carry `patched: true`
and a `variant` relative to the working directory. This includes every cell affected by a shared Param change. All other
cells carry `patched: false` and omit `variant`. If all required Checks can run on one cell, use
`verify INPUT --variant ID --fix --output FILE.json` to save its repair. `verify` never modifies `.svgx` or `.tsx`
source files in place.

When a cell fails, `verify --matrix` includes `summary.byAxis` in JSON and the same `byAxis` list in the JSON Lines
summary. Group completed cells by each original Axis value in expansion order. Each group with a failure reports `axis`,
`value`, `failed`, and `total`. Count a failed cell once per Axis after any repair. Keep whole-set Findings separate.
Overrides do not change the original groups.

### `diff`

`diff` emits `SemanticDiff` (`sumi.diff/1`) through three mutually exclusive invocation forms covering the four
[Semantic Diff](protocol.md#semantic-diff) modes. Reject any other combination with exit code `2` (`invalid-flag`)
before loading modules:

1. Two positional inputs (`sumi diff INPUT_A INPUT_B`): `INPUT_A` is side `A` and `INPUT_B` is side `B`. Reject
   `--baseline` and `--sequence`. If either side is an external `.svg`, run `inkscape` mode. To compare two `Matrix`
   cells, pass two saved cell Variants from the same Matrix (`variant` mode). Other pairs of individual renders use
   `baseline` mode. Reject an unselected Matrix on either side.
2. Baseline (`sumi diff CURRENT --baseline REF`): `REF` is side `A` and `CURRENT` is side `B`. Reject a second
   positional input and reject `--sequence`. Use `baseline` mode with one current document. If `CURRENT` is a saved cell
   and `REF` is a Matrix module, select the same original cell ID on side A. Reject any other unselected Matrix.
3. Sequence (`sumi diff MATRIX --sequence`): Emit adjacent pairs `(cell[i], cell[i + 1])` in expansion order for a
   `Matrix` input. Reject a second positional input and reject `--baseline`. A single cell yields zero pairs.

On both `verify` and `diff`, prefix Git revisions on `--baseline` with `git:` (for example `git:HEAD~1` or `git:main`)
so branch or tag names never collide with filesystem paths. An unprefixed `--baseline` value is always a filesystem path
(a `sumi.baseline/1` file, a bare `sumi.scene/1` file, an `.svg` file, a saved Variant, or a source module). Git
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
5. Load `.svg` baselines through `Derender` with no code execution. Load `.svgx`, `.ts`, `.tsx`, `.js`, `.mjs`, and
   shebang baselines as host-authorized code strictly inside the temporary commit root. Resolve `@elifba/sumi` and
   `@elifba/sumi/*` through the CLI loader, and reject any relative import or symlink that escapes the temporary root. A
   missing historical import fails with exit code `2` (`module-load-error`) and never falls back to the working tree.
   For a `Matrix` with `--variant ID`, select `ID` at that commit. For a saved `Variant` as the current input, replay it
   against its current source first. Evaluate its effective inputs separately against the historical module at the saved
   precision. The historical result is a comparison baseline. Do not require its digests to match the current Variant.
   Never apply candidate `--set`, `--style`, `--profile`, or `--precision` overrides to the baseline.

Repeatable `--lock TARGET` guards compare against side `A`. On `diff --sequence`, reject `Variant` locks and scoped
element locks (such as `front` or `front#cut_outline`) with exit code `2` (`invalid-input`) before rendering, because
adjacent cells have distinct IDs and cannot substitute for each other. Unscoped element locks (such as `#frame`) are
evaluated on each adjacent pair `(cell[i], cell[i + 1])`. Reject `--set`, `--style`, `--profile`, and `--precision` on
`diff`.

### `derender`

`derender` converts an external SVG file (or `-` for standard input) into canonical `.tsx` source through the untrusted
`Derender` pipeline with no `eval`.

`--target '#id'` extracts one reusable fragment and its transitive dependencies by literal ID. `--keep ids` retains
unused auto-generated Inkscape IDs. Reject any `--keep` value other than `ids` with exit code `2`.

Use the [`decompile` result](drawing.md#derender) unchanged. Without `--output`, include it as `tsx` in stdout JSON.
With `--output`, write the same UTF-8 bytes to the file, omit `tsx`, and report `output` and `bytes`.

### `svgx`

`svgx` renders one document (`Drawing`, saved `Variant`, or `Matrix` with `--variant ID`) for terminal pipelines and
shebang scripts. It uses the same loader as `sumi render`. Run `svgx --help` for usage and `svgx --version` for the
package version.

Use the [render](#render) format and precision rules. By default, `svgx` writes canonical formatted SVG bytes directly
to stdout with no JSON envelope.

`--save` writes `<stem>.<ext>` beside the input file (`srv/copperplate.svgx` writes `srv/copperplate.svg`, and
extensionless `srv/copperplate` writes `srv/copperplate.svg`, where `<ext>` matches `--format`). Accept `--save` only
for a single `Drawing` input. Reject `--save` on `Matrix` or `Variant` inputs, and reject `--save` combined with
`--output`, with exit code `2`.

When you pass `--save` or `--output`, stdout stays empty on success and the file follows the no-clobber (`--overwrite`),
source-protection, and atomic installation rules. The `png` and `pdf` formats require `--output` or `--save`.

Reject `--matrix`, `--jsonl`, `--proof`, `--paper`, `--crop`, `--policy`, `--checks`, `--lock`, `--baseline`, `--fix`,
`--sequence`, `--target`, and `--keep` with exit code `2`.

On validation, operational, or cancellation failures (exit codes `2`, `6`, or `130`), stdout stays empty so shell
redirection such as `./copperplate > out.svg` never writes error text or JSON into the SVG file. Write the human
diagnostic to stderr. If canonical hashes cannot be certified because a projection is unresolved, `svgx` still emits the
rendered artifact (to stdout, `--output`, or `--save`), writes the `incomplete-render` diagnostic to stderr, and exits
with code `3`.

Use `#!/usr/bin/env svgx` to write SVG to stdout, or `#!/usr/bin/env -S svgx --save` to write `<stem>.svg` beside the
script.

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
`output`, `provenance`, `variant`) as the aggregate JSON form. For a single result, add `type` to the single-result
object. Do not invent a batch index or cell identity. Count that result once, including on domain failure.

On `verify --matrix --fix`, wait for the combined decision before emitting any cell result. When whole-set Checks run on
`verify --matrix`, emit one `{"type":"set","command":"verify","exitCode":N,"setFindings":[...]}` line after all cell
lines and before `summary`. Compute `N` from the set alone (`4` for any failure, otherwise `3` for incomplete coverage,
otherwise `0`). On a top-level preflight failure before items execute, emit one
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

Use zero-based indices. On preflight failure the aggregate has an empty `items` array. If a batch stops early, report
the completed items and the failing item if one started. Count only those items. Report cancellation or a failure
outside an item in the batch diagnostics. Never emit a successful set result for a partial Matrix.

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

Machine commands write files only when `--output` is given. `svgx` writes files only when `--output` or `--save` is
given. Reject `--overwrite` without either destination (`invalid-flag`). Apply the installation rules only when the
command has a file to write. A rejected or unnecessary repair leaves an existing destination untouched.

`--jsonl` leaves the file format unchanged. For a JSON report file, write the same single or aggregate JSON object and
final newline that the command emits without `--jsonl`. For example,
`diff box.tsx --sequence --jsonl --output report.json` writes one aggregate object to the file and one line per pair
followed by the summary to stdout.

| Invocation                      | Contents written to `--output`                           | Written on exit codes                                           |
| ------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------- |
| `render` (single)               | Rendered `.svg`, `.png`, or `.pdf` artifact              | `0`, `3` (not `--proof`)                                        |
| `render --matrix`               | Directory containing the installed cell artifacts        | Per cell, `0` or `3` without `--proof`, only `0` with `--proof` |
| `derender`                      | Formatted `.tsx` source text                             | `0`                                                             |
| `inspect` (single `snapshot`)   | Raw `sumi.baseline/1` JSON (no stdout wrapper)           | `0`                                                             |
| `inspect` (all other forms)     | JSON report (single or batch aggregate)                  | `0`                                                             |
| `verify --fix` (single)         | Raw Variant JSON (only when `patched` is `true`)         | `0`, `4`                                                        |
| `verify --matrix --fix`         | Rejected with `--output` (exit code `2`, `invalid-flag`) | None                                                            |
| `verify` (without `--fix`)      | JSON report (single or batch aggregate)                  | `0`, `3`, `4`, `5`                                              |
| `diff` (single or `--sequence`) | JSON report (including `incomplete` pairs)               | `0`, `3`, `5`                                                   |

Protect all inputs, including local imports, resources, Variant sources, and files supplied through `--baseline`,
`--checks`, or `--policy`. Resolve real paths and compare file identities so aliases cannot bypass protection. Never
replace existing source modules (`.svgx`, `.ts`, `.tsx`, `.js`, `.mjs` or an `svgx` shebang), even on `derender` with
`--overwrite`. A protected destination gives exit code `6` (`output-error`).

If a non-source destination already exists, fail with exit code `6` (`output-exists`) unless `--overwrite` is set.

Write complete bytes to a temporary file inside the destination directory and flush its contents before installation.
Install with a no-clobber link by default, or an atomic rename when `--overwrite` is set. Remove temporary files on
failure or cancellation so an incomplete file is never installed. Emit success JSON on stdout only after file
installation completes.

For `render --matrix --output DIR`, `DIR` must already exist as a directory. If it is absent or is not a directory, fail
with exit code `6` (`output-error`). Preflight every cell name and every intended destination before writing any file.
Encode each `variantId` into one portable filename component by keeping ASCII `[A-Za-z0-9._%-]` unchanged (so default
percent-encoded IDs from [Matrix expansion models](matrix.md#matrix-expansion-models) are not double-encoded) and
percent-encoding every other UTF-8 byte as lowercase `%xx`, then append `.<ext>`. Measure the full UTF-8 byte length of
`<encoded>.<ext>` against `min(255, NAME_MAX)` for `DIR` (using `255` when `NAME_MAX` is unavailable). If any filename
exceeds that limit, fail during preflight with exit code `6` (`output-error`) before installing any file, reporting the
original `variantId`, its encoded byte length, and the limit so the author can supply a shorter `variantId(ctx)`. Also
reject `.`, `..`, trailing dots or spaces, Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1` through
`COM9`, and `LPT1` through `LPT9`, case-insensitive, with or without an extension), paths outside `DIR`, and
case-insensitive collisions across cells (including any collision involving literal `%` in custom IDs) with exit code
`6` (`output-collision`). Always preserve the original `variantId` in every JSON and JSON Lines record. Report each
written file and each failure in cell order. Keep already-installed files on a partial batch, and return the exit code
from the precedence table above (for example `130` for cancellation after installing the first file, `2` for a later
validation failure, and `6` only when an output or backend error is the highest-precedence failure).

## Runtime, layout, and distribution

The `cli/` directory follows the repository single-word naming rule:

- `cli/src/svgx/index.ts` runs one Drawing and writes raw SVG.
- `cli/src/index.ts`: Entrypoint that dispatches each command through lazy dynamic `import()` so `--help` and
  `--version` skip loading unused subsystems such as `derender`, `audit`, `mcp`, or optional encoders.
- `cli/src/parse.ts`: Strict flag and `inspect` query parser.
- `cli/src/output.ts`: JSON, JSON Lines, stderr escaping, and atomic file installation.
- `cli/src/error.ts`: Diagnostic codes and exit-code precedence.
- `cli/src/prepare.ts` resolves selections, saved inputs, overrides and provenance for commands and batches.
- `cli/src/command/` contains the command implementations and their analysis, documentation and Lock queries. Keep
  output encoding, cropping and Proof registration in `render.ts`.
- `cli/src/loader/index.ts` selects `node.ts` or `bun.ts` on demand. Both hosts use `resolve.ts` for source resolution
  and dependency tracking. `git.ts` reads historical baselines.
- `cli/test/`: Integration, JSON Lines, MCP parity, and standalone smoke tests.

Source imports such as `./parallel-pen.js` refer to the emitted module. In a source workspace, resolve an absent
relative `.js` entry to its unique `.ts` or `.tsx` source. Reject ambiguous candidates across loaders with exit code `2`
(`ambiguous-import`).

Each MCP tool call and each `git:` baseline load runs in an isolated module-loading scope on both `Node 26+` and `Bun`.
Neither runtime reuses a cached ESM module from an earlier MCP call or from the candidate tree for any `Drawing`,
`Matrix`, `--policy` module, or transitive local import. A second MCP call after editing a local imported helper must
match a fresh CLI invocation in geometry, Findings, Provenance, and source fingerprints. A fresh worker per call can
also let a long-lived MCP process reclaim replaced module graphs.

Development and `npm` usage target `Node 26+`. The Node loader uses `module.registerHooks` and `oxc-transform` for user
`.svgx` and `.tsx` compilation and `@elifba/sumi/*` package subpath resolution.

Both loaders apply the [Prelude](drawing.md#prelude) to the TypeScript entry, local TypeScript dependencies, and
extensionless Sumi scripts. Resolve only unbound value references. Preserve local names and source locations. Keep the
bindings inside each module and use the original file bytes for the source fingerprint. Leave JavaScript imports, JSON
data, and external SVG data unchanged. The loaders transpile source without running the TypeScript type checker.

Zero-dependency standalone binaries compile with
`bun build --compile --no-compile-autoload-dotenv --no-compile-autoload-bunfig --external oxc-transform`. The Bun loader
does not use the Node transformer. A thin `Bun.plugin` hook resolves `@elifba/sumi`, `@elifba/sumi/jsx-runtime`,
`@elifba/sumi/jsx-dev-runtime`, and canonical `@elifba/sumi/*` subpaths inside user `.svgx` and `.tsx` files without
`node_modules`. Both loaders must select `@elifba/sumi` as the JSX import source even when the input directory has no
`tsconfig.json`. Support the [spread-before-key case](drawing.md#tsx-runtime-and-vnode-tree) on both hosts. Release
automation runs an isolated `./sumi render` smoke test (plus `svgx` and `derender` checks) outside any `node_modules`
directory.

The CLI reads no implicit configuration environment variables. It uses `PATH` only to locate optional `rsvg-convert` and
`git`. Autoloading of `.env` and `bunfig.toml` stays disabled in compiled binaries. Internally, `sumi mcp` sets
`SUMI_MCP_CHILD=1` when spawning each isolated per-call CLI child process.

The CLI and MCP adapter serialize their own response envelopes. Neither loads `oxfmt` or reads project formatting
settings at runtime. Preserve the library's SVG and TSX strings through JSON, JSON Lines, and JSON-RPC encoding.

## MCP stdio adapter

`sumi mcp` exposes exactly five tools: `render`, `inspect`, `verify`, `diff`, and `derender`. It omits `svgx` and `mcp`.

The adapter supports the
[MCP 2025-11-25 lifecycle](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle) and accepts clients
that request `2025-06-18`. Send one JSON-RPC message per line. Use `initialize`, then `notifications/initialized`,
`tools/list`, and `tools/call`. The adapter also answers `ping`. Each tool call runs in a fresh CLI process with a
separate standard input. Read the CLI response from `structuredContent`. The text content contains the same JSON object.
A nonzero CLI exit code sets `isError` to `true`.

The adapter runs tool calls in request order. Send `notifications/cancelled` with the request ID to stop a pending call.
Closing standard input cancels all pending calls. The adapter stops a child after two minutes or if its response exceeds
256 MiB.

Each tool schema maps CLI flags 1:1 to JSON properties, with these stdio transport exceptions:

- Single-word flags keep their exact lowercase names. Repeatable `--set` and `--style` map to `set` and `style` objects,
  repeatable `--lock` maps to `locks` (string array), repeatable `--checks` maps to `checks` (string array of
  `sumi.checks/1` paths), and valueless switches map to booleans. Supply `set` and `style` values in their declared JSON
  types. A text Param accepts an empty string if its length constraint permits it.
- Map `INPUT` and `QUERY` to `input` and `query`. With `input`, `variant` selects a cell ID. Without `input`, `variant`
  must be a saved Variant path. To query that file, pass its path as `input` and omit `variant`.
- Reject `input: "-"` (and `a: "-"` or `b: "-"`) before reading standard input, returning `ok: false`, `exitCode: 2`,
  and `invalid-input` without disturbing the JSON-RPC stream. Subsequent requests remain readable and receive their own
  responses.
- Omit `jsonl`, `help`, and `version` from every MCP tool schema. Reject them with `exitCode: 2` (`invalid-flag`). Batch
  calls return the aggregate JSON object above inside one JSON-RPC tool response.
- For `diff`, accept exactly one of three forms: two inputs (`{"a","b"}`), baseline (`{"input","baseline"}`), or
  sequence (`{"input","sequence":true}`). Reject missing or mixed forms with `exitCode: 2` (`invalid-flag`) before
  loading modules.

Stdout carries strictly MCP JSON-RPC frames. Send human diagnostics to stderr only. Tools return the same structured
JSON payload and `diagnostics` array as the CLI, including full `findings`, `setFindings`, `uncertifiedChecks`, or
`SemanticDiff` payloads on exit codes `3`, `4`, and `5`. Binary `png` and `pdf` formats still require `output`.

| Tool       | Arguments                                       | Success             | Example error                                         |
| ---------- | ----------------------------------------------- | ------------------- | ----------------------------------------------------- |
| `render`   | `{"input":"copperplate.tsx"}`                   | `svg`, `provenance` | `backend-unavailable` for a requested missing encoder |
| `inspect`  | `{"input":"sheet.tsx","query":"inventory"}`     | Physical inventory  | `invalid-query` for a malformed query                 |
| `verify`   | `{"input":"sheet.tsx","policy":"print"}`        | Checks and Findings | `needs-dom` for an unresolved required bound          |
| `diff`     | `{"a":"a.tsx","b":"b.tsx"}`                     | `SemanticDiff`      | `invalid-flag` for mixing `input` and `a`             |
| `diff`     | `{"input":"sheet.tsx","baseline":"prior.json"}` | `SemanticDiff`      | `missing-baseline` for an absent reference            |
| `derender` | `{"input":"classic.svg","target":"#ZIGZ"}`      | `tsx`               | `invalid-input` for `input: "-"` or missing target    |
