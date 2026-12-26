# Iris selection and review

Use this when the target comes from a canvas, a pen, a selection or a review. Act through the capabilities the host
actually exposes. Sumi MCP provides `inspect`, `render`, `verify`, `diff` and `derender`. The host owns live attention,
overlays, approval, history and source writes.

## Resolve “this one”

1. Bind the request to the active Work, Source, Entry, cell, mount, revision and Diff side when present. A file path
   runs its default export. If the chosen Entry differs, use the loaded host Entry. If that is unavailable, report the
   mismatch rather than inspecting a different drawing.
2. Use the ordered selection and the active hit in `cycle`. Treat the hovered key and pen position as context. Read the
   current file, root, group, placement and definition guidance supplied by Iris. If the scope changed, ask the host for
   fresh context before proposing an edit.
3. Keep the exact occurrence key, subpath and branch. Use `nearest` at the pointer in document mm. At a crossing, keep
   the chosen edge and `t`. If two hits are still plausible, show both and ask which one. A `questionPin` reply resolves
   a selection. It grants no edit permission.

| Intent                         | Good                                                                                                    | Bad                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| “Mark every 5 mm on this bend” | Request `ticks` with `step: 5` and the requested `length`. Preview the returned lines as constructions. | Write sampled points back into the Drawing         |
| “Only this copy”               | Check `affected` and use a placement-local binding if one exists                                        | Edit a shared definition and hide the other change |
| “Do these strokes join?”       | Report `distance`, tangent `angle` and signed `turn` from `contact`                                     | Infer tangency from a small gap                    |
| “Drag the grip”                | Resolve `solveHandle` from the start state for each preview                                             | Accumulate rounded pointer deltas                  |
| “Undo”                         | Let the host restore values and selection under a new revision                                          | Reapply an old inverse patch to a changed Source   |

## A shared crown

In [Crown](../examples/crown.svgx), the lower arch is a rotated `use`. The user asks “Can you lower the tip of the
selected arch by 2 mm?” Here is the host's attention packet.

```json
{
  "schemaVersion": "sumi.attention/1",
  "unit": "mm",
  "surface": "single",
  "revision": "r4",
  "target": { "drawing": "examples/crown.svgx" },
  "selections": [{ "kind": "pick", "stableKey": "#copy/#arch" }],
  "cursor": { "x": 30, "y": 6 },
  "hoveredStableKey": "#arch"
}
```

The pointer is over the upper arch. The user explicitly asked about the selection, so keep `#copy/#arch`. If they had
said “the one under the cursor”, use `#arch` and check the hit at (30, 6) instead. Pass these arguments to MCP `inspect`
to locate the selected tip and the corresponding point on the upper stroke.

```json
{
  "input": "examples/crown.svgx",
  "query": { "op": "at", "stableKey": "#copy/#arch", "where": "bottom", "other": "#arch" }
}
```

Read `result.location.point` at (30, 58) and `result.corresponding.point` at (30, 6). Asking for the top of both paths
would select different parts of the drawing. To preview “move this lower tip down 2 mm”, use the same occurrence and a
document-space displacement.

```json
{
  "input": "examples/crown.svgx",
  "query": { "op": "move", "stableKey": "#copy/#arch", "where": "bottom", "by": { "x": 0, "y": 2 } }
}
```

The result names both `#arch` and `#copy/#arch` in `affected`. Its bounds describe the selected copy. Measure the other
copy separately. If the request says **only the lower one**, stop here. A useful reply is “The two arches share Rise.
Moving the lower tip down 2 mm also lifts the upper tip 2 mm. Should I give the lower arch its own input?” A separate
input needs an authorized source proposal.

## A shared change the user can review

If the user wants both tips farther apart, try `rise=6`. The upper tip moves from y = 6 to 4 mm and the lower from 58 to
60 mm. Repeat the `at` query with `where: { fraction: 0 }` and `where: { fraction: 1 }` before and after the override.
Both upper feet stay at y = 28 mm and both lower feet at y = 36 mm. Use the same target and revision for the overlay.

```json
{
  "schemaVersion": "sumi.overlay/1",
  "unit": "mm",
  "id": "arches",
  "surface": "single",
  "revision": "r4",
  "target": { "drawing": "examples/crown.svgx" },
  "primitives": [
    { "kind": "dimension", "id": "lift", "from": { "x": 30, "y": 6 }, "to": { "x": 30, "y": 4 }, "text": "2 mm" },
    { "kind": "ghost", "id": "both", "patch": { "params": { "rise": 6 } } }
  ]
}
```

For host code, use `decodeAttention` and `decodeOverlay` from `@elifba/sumi/wire` with the active scope. Wire points and
path queries both use `{ x, y }` in millimeters. Discard stale replies. Only a host that offers overlays can show this
packet. With CLI access alone, report the preview values and affected keys.

## Respect the owner

- **Handle.** For a drag of `crown`, call `solveHandle(target, "crown", point, start)` with the original `start.pointer`
  and all `start.params`. Use its solved values. The user may drag beyond the permitted range. A Bézier control belongs
  to the path. A Handle binds a gesture to Params.
- **Variant.** Show the candidate against the current render. Keep approval bound to the exact target, revision,
  candidate, preview and scope with `approvalKey`. Invalidate it on any change. On explicit Apply, recheck Locks and
  Checks and reject changes outside approved cells. A failed batch leaves every cell intact. A repair must improve or
  clear its Finding. Overlay v1 and `sumi.variant/1` carry Params, Profile, named Style (`style`), and selector
  overrides (`rules`).
- **Source.** Apply only changes Variant state. For a structural edit, show a separate source diff, preview the
  authorized candidate and confirm the current revision before a permitted write. For an external SVG or a computed path
  with no binding, offer a temporary construction. Never replace the author's source with projected coordinates.
