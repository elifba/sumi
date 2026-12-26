# Inspect, compare and verify

Use the narrowest query that answers the question. Sumi's machine commands return JSON. `svgx` writes formatted SVG to
stdout. Both can run executable modules. For an existing SVG use `inspect`, `verify`, `diff` or `derender`.

## Find the binding

| Question                      | Query for `sumi inspect INPUT`            | Use                                                                           |
| ----------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------- |
| What does the file say?       | `preamble` on a module                    | Literal guidance without executing code                                       |
| What is the scope?            | `brief`                                   | Source, cell, unit, scale, counts (including input counts)                    |
| Which inputs exist?           | `inputs`                                  | Declared Params, units, ranges, Style, Profiles, current values and Handles   |
| Why is a row unavailable?     | `excluded` with `--set` or `--profile`    | Matching included cell IDs and excluded `{ row, reason }` entries             |
| Which instructions apply?     | `doc` then `'doc(#copy/#arch)'`           | Root, ancestors, occurrence, definition and modules                           |
| Which element?                | `anchors` then `'nodes(#copy)'`           | Exact occurrence key and placement                                            |
| What controls it?             | `'trace(#copy/#arch)'`                    | Reported source and explicit stroke bindings. Inspect the owner if necessary. |
| What does production see?     | `inventory`                               | Plotter travel, laser cuts and print ink/margins in mm                        |
| Can I trust the measurements? | `unresolved` and `findings`               | Missing bounds and applicable Checks                                          |
| What changed?                 | `snapshot` with `--output` before editing | A full-precision baseline for later comparison                                |

An exact occurrence key (`stableKey`) identifies one rendered instance, whereas a bare `#id` selector in `nodes` or
spatial predicates matches every copy. `trace`, `doc`, and path queries resolve an exact `stableKey` first, so both
`trace(#arch)` and `trace(#copy/#arch)` work in Crown. `trace` reports explicit geometric stroke bindings and source
locations only. Use `inputs` for declared Params, ranges, Style, Profiles, current values and Handles. `sensitivity` and
`scan` show observed hash and bound effects, not declared bindings or edit authority.

## Spatial predicates and parameter trials

All spatial queries return physical millimeters and degrees (`unit: "mm"`).

| Query                                    | Purpose                                                           |
| ---------------------------------------- | ----------------------------------------------------------------- |
| `'distance(a, b[, centerline\|ink])'`    | Minimum gap between occurrences (0 on contact)                    |
| `'pitch(selector[, centerline\|ink])'`   | Perpendicular gaps between parallel lines (including clipped)     |
| `'contains(outer, inner)'`               | Inclusive geometric containment                                   |
| `'overlaps(a[, b])'`                     | Interior intersection within one set or between two sets          |
| `'occluded(a[, b])'`                     | Full opaque coverage by later ink in paint order                  |
| `'aligned(selector, x\|y[, tolerance])'` | Check whether centers align within tolerance (default `0.01` mm)  |
| `'spacing(selector, x\|y)'`              | Successive center-to-center gaps along an axis                    |
| `'clearance(selector[, box[, basis]])'`  | Signed gap to `trim`, `inner`, or `bleed` (`centerline` or `ink`) |
| `'recover(selector, x\|y)'`              | Infer regular spacing (`span`, `pitch`, `members`, residuals)     |
| `'sensitivity([param])'`                 | Probe each numeric Param independently (or one named Param)       |
| `'scan(param, low..high, step)'`         | Sweep one numeric Param across a range without accumulating edits |

## Structured requests

Pass the query object directly to the MCP `inspect` tool. On the CLI quote the JSON as one argument. Use `stableKey`
from the active occurrence, including the placement path. Add `subpath` for compound paths.

| Need                                         | Operation | Additional inputs                                   | Read                                               |
| -------------------------------------------- | --------- | --------------------------------------------------- | -------------------------------------------------- |
| Corresponding points                         | `at`      | `where`, optional `other`                           | `location`, `corresponding`                        |
| Locate the pointer                           | `nearest` | `point`                                             | `locations`, including ties                        |
| Normal marks                                 | `ticks`   | positive `step`, `length`                           | `lines`                                            |
| Check a join                                 | `contact` | `where`, `other`, optional `otherSubpath`, `offset` | `contacts` with gap, angle and turn                |
| Move a point and insert a node if needed     | `move`    | `where`, `by`                                       | `affected`, `beforeBounds`, `afterBounds`, `edges` |
| Pull a Bézier interior without adding a node | `pull`    | interior `where`, `by`                              | Same preview                                       |
| Adjust a control                             | `control` | `node`, `side`, `by`, optional `mode`               | Same preview                                       |

Use `where: "top"` for a unique extreme, `where: { edge: 1, t: 0.5 }` for a branch, `where: { fraction: 0.5 }` for half
the path length or `where: { distance: 7 }` for a distance. An edge parameter and a fraction range from 0 to 1. Pull
requires an interior point. `by` is a displacement in document mm. No path query changes source.

## Operational flags

- `render`: `--format svg|png`, `--proof [--paper NAME]`, `--crop X,Y,W,H[,ZOOM]`, `--precision N`, `--variant ID`,
  `--matrix`, `--set`, `--style`, `--profile`, `--output`, `--overwrite`, `--jsonl`.
- `verify`: `--policy print|plotter|laser|FILE`, `--checks FILE.json`, `--baseline REF --lock TARGET`, `--fix`,
  `--variant ID`, `--matrix`, `--set`, `--style`, `--profile`, `--precision`, `--output`, `--overwrite`, `--jsonl`.
- `diff`: `A B`, `INPUT --baseline REF` (including `git:HEAD`), or `MATRIX --sequence`, with `--lock`, `--output`,
  `--overwrite`, `--jsonl`.
- `derender`: `INPUT` (or `-` for stdin), `--target '#id'`, `--keep ids`, `--output`, `--overwrite`.
- `svgx`: `--save` (writes `<stem>.<ext>` beside a Drawing), `--format`, `--precision`, `--output`, `--overwrite`.

## Select a Matrix cell

[Sizes](../examples/sizes.svgx) imports [Rows](../examples/rows.svgx). Keep these files together.

```sh
sumi inspect examples/sizes.svgx matrix
sumi render examples/sizes.svgx --matrix
```

Read `result.cells[].variantId`. Use the exact ID with `--variant ID` for one cell. The two selected spans are 45 and 46
mm. The candidate 106 is available to choose later. A computed axis filters rows. Change its inputs to change its
result. Check batch `items` and `summary`, including failures. Verify the whole Matrix for set Checks.

## Compare a change

When outputs are requested, use a fresh directory or fresh names. Here the two files are saved in the current working
directory. Use an authorized, writable copy of the examples.

```sh
sumi render examples/crown.svgx --output original.svg
sumi render examples/crown.svgx --set rise=6 --output raised.svg
sumi diff original.svg raised.svg
```

A changed shape can still give exit 0. Inspect the verdict and the reported keys. For a Lock, use the actual saved
baseline and target. A comparison of rounded SVG files cannot replace full-precision evidence.

## MCP transport

Start `sumi mcp` only when a client needs a local server. Discover tools with `tools/list`. For `render`, send
`{"input":"examples/crown.svgx","set":{"rise":6},"style":{"ink":"blue"}}`. For `diff`, send
`{"a":"original.svg","b":"raised.svg"}`. Use `locks` for repeatable `--lock` targets. Read `structuredContent` even on
`isError`. Keep `diagnostics`, failed Checks and unresolved measurements distinct. The host supplies the active working
directory and access.
