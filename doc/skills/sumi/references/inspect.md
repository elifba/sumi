# Inspect, compare and verify

Use the narrowest query that answers the question. Sumi's machine commands return JSON. `svgx` writes formatted SVG to
stdout. Both can run executable modules. For an existing SVG use `inspect`, `verify`, `diff` or `derender`.

## Find the binding

| Question                      | Query for `sumi inspect INPUT`            | Use                                                                       |
| ----------------------------- | ----------------------------------------- | ------------------------------------------------------------------------- |
| What does the file say?       | `preamble` on a module                    | Literal guidance without executing code                                   |
| What is the scope?            | `brief`                                   | Source, cell, unit, scale, counts                                         |
| Which instructions apply?     | `doc` then `'doc(#copy/#arch)'`           | Root, ancestors, occurrence, definition and modules                       |
| Which element?                | `anchors` then `'nodes(#copy)'`           | Exact occurrence key and placement                                        |
| What controls it?             | `'trace(#copy/#arch)'`                    | Reported source and bindings. Inspect the owning expression if necessary. |
| Can I trust the measurements? | `unresolved` and `findings`               | Missing bounds and applicable Checks                                      |
| What changed?                 | `snapshot` with `--output` before editing | A full-precision baseline for later comparison                            |

A selector such as `#arch` can match more than one occurrence. A trace needs exactly one. In Crown, use `nodes(#copy)`
to find the rotated path and `trace(#copy/#arch)` to trace it. A source location alone cannot establish that a Param
controls the requested edit.

## Structured requests

Pass the query object directly to the MCP `inspect` tool. On the CLI quote the JSON as one argument. Use `stableKey`
from the active occurrence, including the placement path. Add `subpath` for compound paths.

| Need                                         | Operation | Additional inputs                                        | Read                                                     |
| -------------------------------------------- | --------- | -------------------------------------------------------- | -------------------------------------------------------- |
| Corresponding points                         | `at`      | `where`, optional `other`                                | `location`, `corresponding`                              |
| Locate the pointer                           | `nearest` | `pointMm`                                                | `locations`, including ties                              |
| Normal marks                                 | `ticks`   | positive `stepMm`, `lengthMm`                            | `linesMm`                                                |
| Check a join                                 | `contact` | `where`, `other`, optional `otherSubpath` and `offsetMm` | `contacts` with gap, angle and turn                      |
| Move a point and insert a node if needed     | `move`    | `where`, `byMm`                                          | `affected`, `beforeBoundsMm`, `afterBoundsMm`, `edgesMm` |
| Pull a Bézier interior without adding a node | `pull`    | interior `where`, `byMm`                                 | Same preview                                             |
| Adjust a control                             | `control` | `node`, `side`, `byMm`, optional `mode`                  | Same preview                                             |

Use `where: "top"` for a unique extreme, `where: { edge: 1, t: 0.5 }` for a branch, `where: { fraction: 0.5 }` for half
the path length or `where: { distanceMm: 7 }` for a distance. An edge parameter and a fraction range from 0 to 1. Pull
requires an interior point. `byMm` is a displacement in document mm. No path query changes source.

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
`{"inputA":"original.svg","inputB":"raised.svg"}`. Read `structuredContent` even on `isError`. Keep `diagnostics`,
failed Checks and unresolved measurements distinct. The host supplies the active working directory and access.
