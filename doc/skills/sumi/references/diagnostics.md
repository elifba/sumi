# Diagnostics and misleading results

Start with the first failing command and its input. Keep the target and overrides fixed as you narrow the problem. Read
`diagnostics[].code` and `detail`. When a batch partly succeeds, inspect the failing item.

## A query fails

On [Crown](../examples/crown.svgx), `#arch` has two edges. The following requests illustrate the difference.

| Good                                      | Bad                                                        | Why                                                                                   |
| ----------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `"where":{"edge":0,"t":0.5}`              | `"where":{"t":0.5}`                                        | `invalid-query` with “Specify the edge.” The parameter is local to one edge.          |
| `"where":{"fraction":0.5}`                | `"where":{"fraction":50}`                                  | A fractional length ranges from 0 to 1.                                               |
| `"stableKey":"#copy/#arch"`               | `"stableKey":"#copy"`                                      | The selected path is inside the placement.                                            |
| `"op":"move","where":"top"`               | `"op":"pull","where":"top"`                                | This crown is already a node. Pull needs a Bézier interior.                           |
| `sumi inspect examples/sizes.svgx matrix` | `sumi inspect examples/sizes.svgx doc` without a selection | `invalid-input`. Choose a cell for its documentation or add `--matrix` for all cells. |

## A command returns a diagnostic

| Exit | Code                                    | Next action                                                                                                                             |
| ---- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 2    | `invalid-flag`, `invalid-input`         | Read `sumi COMMAND --help`. Check the input kind, selection and units. Static SVG accepts no Param overrides.                           |
| 2    | `module-load-error`, `ambiguous-import` | Check the defining file and sibling names. Keep the original module graph.                                                              |
| 2    | `missing-baseline`, `replay-mismatch`   | Locate the original source revision and full-precision evidence. Report a missing baseline.                                             |
| 3    | `needs-dom`, `incomplete-verification`  | Find unresolved keys. Request measurement in the matching browser mount with the right fonts. A filter may still lack bounds.           |
| 3    | `incomplete-diff`                       | Inspect ambiguous siblings and missing geometry. Give items meaningful stable IDs in the source when authorized. Preserve existing IDs. |
| 3    | `incomplete-render`, `incomplete-proof` | Check which artifact was produced and which evidence is missing before reporting success.                                               |
| 4    | `policy-failure`                        | Report the failing Finding, measured value and limit. Fix the cause and rerun the Check.                                                |
| 5    | `lock-violation`                        | Compare with the protected baseline. Preserve the Lock. A topology change can fail it even if the image looks unchanged.                |
| 6    | `backend-unavailable`                   | Identify the missing encoder. Check the SVG separately and state which export remains unavailable.                                      |
| 6    | `output-exists`, `output-collision`     | Pick a distinct authorized output name. Confirm replacement before overwriting.                                                         |

## A result looks wrong

- **Nothing moved.** Keep the path returned by an edit. Check the occurrence, current cell, revision and transform
  before changing the numbers. A preview never commits a change.
- **The shift is ten times too large.** Compare local width and placed width. A 2-unit line under a scale of 2 on a
  centimeter canvas spans 40 mm. `scene.path(key)` already returns document millimeters.
- **The mark drifted.** Follow the original branch with `corresponding`. A nearest point can switch branches. A
  continuous tie gives `null`. A length calculation can also give `null` when the work limit is reached.
- **The edge is clipped.** Inspect the viewBox, actual transform, stroke width, joins, clips and ink bounds. Fix the
  layer that caused the mismatch. Extra padding or nonuniform scaling can mask a faulty construction.
- **Verification passed with no Checks.** Report the empty set and measure the requested constraint directly. A
  successful command alone cannot certify clearance, legibility or a physical print.
