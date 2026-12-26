---
state: active
created: 2026-12-16
updated: 2026-12-24
---

# Protocol specification

This document specifies the client-agnostic `scene` measurement, `audit` verification, `Lock`, `SemanticDiff`, `matrix`
`solveHandle`, and `wire` feedback and overlay packets of `sumi`. Command-line syntax, `svgx`, and MCP live in the
[CLI specification](cli.md). Core drawing rules live in the [Drawing specification](drawing.md), and variation models
live in the [Matrix specification](matrix.md).

- [Ownership and boundaries](#ownership-and-boundaries)
- [Scene and SceneSnapshot](#scene-and-scenesnapshot)
  - [Placed paths](#placed-paths)
- [Policy, Check, and Finding](#policy-check-and-finding)
- [Lock](#lock)
- [Semantic Diff](#semantic-diff)
- [Handle interaction](#handle-interaction)
- [FeedbackPacket](#feedbackpacket)
- [Agent visual overlay (`OverlayPacket`)](#agent-visual-overlay-overlaypacket)
- [Live attention stream (`LiveAttention`)](#live-attention-stream-liveattention)
- [Wire examples](#wire-examples)
- [CLI and MCP surface](#cli-and-mcp-surface)

## Ownership and boundaries

1. **Zero UI and zero embedded AI:** `sumi` contains no HTTP server, no workspace state machine, no LLM SDK, and no API
   key handling.
2. **Symmetric protocols:** Companion workbenches (`iris`), Playwright, thin external clients (such as tablet tools),
   and coding agents consume the exact same JSON structures produced by the CLI, `scene`, `matrix`, `audit`, and `wire`.
3. **Versioned payload contracts:** Every public payload (`SceneSnapshot`, `SemanticDiff`, `FeedbackPacket`,
   `OverlayPacket`, `LiveAttention`, and `Variant`) carries `schemaVersion`, shares `core`'s strict runtime JSON
   `codec`, and reports omitted-versus-empty fields and version mismatches explicitly. Internally, `core` keeps JSX,
   XML, `Style`, scope resolution, W3C tables, and the JSON `codec` separated. Each producer module owns its own
   lightweight schema module (`matrix` for `sumi.variant/1`, `scene` for `sumi.scene/1`, `audit` for `sumi.diff/1`, and
   `wire` for `sumi.feedback/1`, `sumi.overlay/1`, and `sumi.attention/1`). `wire` imports and re-exports each decoder
   directly from its owner's schema module so a thin client decoding a packet never initializes the renderer, handle
   solver, or an encoder, while browser DOM types stay confined to `@elifba/sumi/dom`. Reject unsupported versions
   before applying updates. Omission supplies no information. An empty list explicitly reports no entries. Only
   documented nullable fields accept `null`. Decode Variants with the [Matrix schema](matrix.md#variant-and-provenance).
   Two additional strict file-exchange records share the same codec outside `@elifba/sumi/wire`: `sumi.checks/1` (owned
   by `audit` for persisted data-only Checks) and `sumi.baseline/1` (owned by `cli` to pair a `SceneSnapshot` with its
   separate `Provenance`).

A host assigns an opaque `revision` to the active state. Change it on source, input, resource, or baseline changes.
Scope targets by revision and one source identity: `{ drawing }`, `{ matrix, variantId }`, `{ matrix }`, or `{ svg }`
when inspecting or reviewing an external `.svg` without `.tsx` source. A blank Draft has a revision and Canvas without a
source. A Diff records both targets. Its spatial updates name side `A` or `B`. Reject stale updates before mutation.

## Scene and SceneSnapshot

The Prelude, `@elifba/sumi` and `@elifba/sumi/scene` expose the same `Scene(drawing, canvas?)` function. It uses the
drawing's Canvas unless you supply a second argument.

Every rendered `Drawing` or ingested SVG yields a structured inspection graph across four explicit assurance stages
without pixel reads on the headless path:

1. **`analytic` / `needs-dom` (browserless):** `Scene(vnode)` computes analytical bounds in document millimeters (`trim`
   top-left origin) with `boundsKind.geometry: "analytic"` for pure vector shapes. It builds physical `inventory`,
   evaluates `<Handle />` descriptors (`id`, `point`, `label`, `guide`), publishes `scene.canvas` forward and inverse
   transforms, and runs spatial predicates. Distinguish missing font metrics that `dom` enrichment can resolve from
   unsupported effects (such as arbitrary filters) that remain `incomplete`. Mark only affected kinds `unknown`, and
   return `needs-dom` on dependent Checks.
2. **`reopened-svg` (external `.svg` ingestion):** Opening an external `.svg` directly via `Derender` evaluates the same
   normalized geometry, `stableKey` paths, and `Canvas` dimensions with `origin: "derendered"`. Because external SVG has
   no parametric source ownership, Param bindings and parametric `Handle` solvers remain absent unless restored in TSX.
3. **`dom` enrichment (`SceneSnapshot`):** When `iris` or Playwright mounts `VNode` via `WeakMap<SVGElement, NodeMeta>`,
   `enrichWithDOM(scene, mount)` transforms DOM `getBBox()` into document millimeters (kind `dom`). It waits for
   selected fonts, records conservative rotated-curve limits, keeps unsupported filter extents `unknown` (`incomplete`
   rather than certified), and attaches optional PNG previews. Live methods, `WeakMap` handles, and DOM nodes stay out
   of `SceneSnapshot`.
4. **`export` stage:** Callers convert structured `export` diagnostics (`usvg` or `svg2pdf` fidelity warnings) into the
   same `Finding` schema.

Each occurrence records `stableKey` and available source and editing metadata (`fillable`, `strokeWidthLocked`, and
`strokeWidthParam` when explicitly bound). Report `geometryBounds`, `strokeBounds`, and `inkBounds` as
`{ x, y, width, height }` or `null`. The corresponding `boundsKind` record has `geometry`, `stroke`, and `ink` entries,
each `analytic`, `dom`, or `unknown`. Include available [input fingerprints](matrix.md#input-fingerprints) in
`SceneSnapshot`. Distinguish an empty known bound from an unknown one by kind. Mark conservative bounds explicitly.
Never certify a result from an approximation that can change the decision.

Call `scene.snapshot({ sourceSha256, inputsSha256 })` with the available fingerprints, or `scene.snapshot()` if neither
is available. The result contains `schemaVersion: "sumi.scene/1"`, the serializable Canvas fields, the fingerprints, and
`nodes` in document order. Use `decodeScene(value)` from `@elifba/sumi/scene` or `@elifba/sumi/wire` to validate a
parsed JSON value. Only the SVG root has `parent: null`. Each other `parent` refers to an earlier `stableKey`.

Call `await enrichWithDOM(scene, mount, fingerprints?)` from `@elifba/sumi/dom` with the Scene from `Scene(mount.tree)`.
The function returns a new snapshot and leaves the headless Scene unchanged. It rejects a different source tree or
precision and a mount that disconnects while fonts load. The local SVG bounds of text and `use` placements map through
`localToMm`. Browser zoom and the host's CSS transform do not enter that map. A rotated or skewed local box can exceed
the transformed glyph bounds. The node and dependent groups record `conservative: true` in this case.

To include a preview, add `preview: exportPNG` from `@elifba/sumi/export` to the third argument. The snapshot then
carries `previewPNG` as base64 without a data URL prefix. The preview uses the Drawing and its render options. It
excludes host CSS, zoom, and overlays. Discard the result if the mount disconnects during encoding.

For plain filled text, the DOM ink box uses the SVG text cell bounds. Keep stroke extents and dependent ink unknown when
the browser cannot measure the outline. Keep affected ink unknown for unsupported clips, masks, and filters. The browser
can measure a `use` placement without identifying its individual painted descendants.

For a referenced fill or stroke, the optional `paintServers` table maps each local `url(#id)` to one canonical string
for the server's geometry and resolved styles. For a referenced `mask` or `clip-path`, the optional `resources` table
maps each local `url(#id)` to the same canonical form. Node `style` records retain `filter` values such as
`drop-shadow(...)`. Compare the entries for each occurrence that uses that reference. If either snapshot lacks this
evidence, a digest change alone cannot identify the affected occurrence.

Known-empty paint servers (gradients with zero stops or all-zero stop opacity, and patterns with zero size or no
rendered content) contribute no ink. Uncertain paint servers (patterns with content or gradients with mixed or unknown
stop opacity) mark only ink-dependent measurements as unknown and leave `geometryBounds` and `strokeBounds` intact.
Visible `filter` effects mark `inkBounds` as unknown without discarding known geometry.

Each node includes its `localToMm` transform and resolved `style`. The `points` list holds line endpoints, polygon or
polyline vertices, rectangle corners, or the center and positive axis endpoints of a circle or ellipse. Rounded
rectangles append both tangent points at the top left. Text and placements record their position. SVG `path` elements
use `segments` instead. Each segment has an uppercase `command`, a subpath `start` flag, and absolute `from` and `to`
points. In `sumi.scene/1`, `bezier` stores the two cubic controls for both degrees. For `Q` and `T`, compute the
equivalent cubic controls before the transform. Keep the original command. An `arc` stores `center`, the axis vectors
`u` and `v`, and the `large` and `sweep` flags. Keep the original numeric precision through these transforms.

Expand [placements](drawing.md#structural-ids-scope-and-stablekey) for measurement. Keep the definition link. Count each
painted leaf once. Keep hidden geometry available for Locks but omit hidden and construction-only content from
production totals. Exclude fully transparent fills and strokes from ink measurements. Intersect visible ink with clips
and masks where supported. Propagate unknown extents only to dependent results. Rerun affected Checks after DOM
enrichment for the same revision.

For rectangular clips, intersect nested viewports and clip paths in document millimeters. Apply the viewport boundary
before `viewBox` alignment. Resolve the mask region and its content separately. Use the paint inherited by the mask
definition. Apply opaque white and black rectangles in order while the visible region remains a single rectangle or is
empty. For a clipped circle or ring, compute the visible ink bounds from both radii and the crop edges. Keep affected
measurements unknown if the renderers disagree. This includes `maskContentUnits="objectBoundingBox"` with percentage
coordinates or with `maskUnits="userSpaceOnUse"`. Keep the target geometry available for spatial queries and Locks.

### Placed paths

Import `Scene` from `@elifba/sumi` or `@elifba/sumi/scene`. Both entries infer the Canvas from the SVG document or its
PreRender. Pass a second argument to supply a Canvas explicitly.

The Scene exposes one [editable path](drawing.md#editable-paths) per subpath of a resolved path occurrence.
`scene.path(stableKey, { subpath: 0 })` returns its `G.Path` in trim-relative millimeters. The subpath index starts at
zero in traversal order. Omit the options for a path with one subpath. Reject an unknown key, a non-path target or an
ambiguous or missing subpath. Resolve the actual path inside a `use` placement, including the placement chain.

For example, place `<path id="line" d="M1 1 H3" />` inside a group scaled by 2 on a centimeter canvas.
`scene.localBounds("#line").width` and `scene.path("#line", { space: "local" }).bounds().width` both give 2.
`scene.path("#line").bounds().width` gives 40 mm. An edit preview reports the placed rectangles in `beforeBounds` and
`afterBounds` and the edited edges in `edges`.

Use `space: "local"` to read the geometry before the occurrence transform. For a singular transform, allow only the
local form. Work from full-precision commands in the live Scene. Retain the original quadratic control and resolve
shorthand controls before changing either neighbor. For `Z`, use the rules of `path.close()`. Preserve the command and
subpath boundaries for comparison even if the closing line has zero length. Keep untouched geometry fixed if a relative
or reflected command depends on an edited predecessor. A source rewrite can make that command explicit. Check any change
in command topology against [Locks](#lock). Leave the source and the Scene unchanged when deriving a path value.

For `other.at({ corresponding: pin })`, require two unedited paths from the same Scene. Match the definition, subpath
and source edge. Carry the local parameter to the other placement. Measure distance and direction again after the full
transform. Under a nonuniform scale, the same parameter can have a different length fraction. A common ID, matching
coordinates or an equal index in a different Drawing cannot establish correspondence.

For pointer edits, convert the pointer to document millimeters and then apply the inverse of the occurrence's
`localToMm`. Use the transform from the start of the gesture. Reject a singular transform. Compute a displacement from
two transformed positions. Apply the edit to the local path. Keep the candidate separate until the host renders and
verifies the intended change.

`scene.inspectPath(query)` takes the same [structured query](cli.md#path-queries) as CLI and MCP `inspect`.
`@elifba/sumi/scene` exports the `PathQuery` and `PathResult` types. Use the result's `op` to distinguish a measurement
from an edit preview. A preview applies the displacement in the selected occurrence, solves the edit in local units and
returns the new contour in millimeters. The `affected` list names all occurrences of the same definition in this Scene.
The bounds describe the selected contour before and after the edit. They exclude paint and clipping.

A `stableKey` identifies an occurrence. A [path node](../../DICT.md#terms) belongs to its geometry. Neither one
establishes a writable source binding. Keep node references and locations in memory. A `sumi.scene/1` snapshot can
supply measurement evidence but cannot restore node identity, source expressions or a Param binding. Keep existing
packet schemas strict. An Overlay can show a construction or a supported Param change. A structural source proposal
requires separate review and authorization.

### Scene documentation

`@elifba/sumi/scene` exports `parseDoc(text)`. It retains the full plain text and returns `{ text, definitions }`. Each
complete `@define` line adds a `{ name, text }` entry in source order. Other lines remain ordinary text.

`scene.doc()` lists nonblank entries once in source tree order, including hidden definitions. Pass an exact `stableKey`
to read the enclosing scopes from the root to the target. For a placement such as `#left/#dot`, the placement comes
first, then the referenced definition and its enclosing scopes. Shared ancestors appear once. An unknown key raises a
`RangeError`.

Each entry includes the parsed text, `stableKey`, `tag`, `origin` (`authored` or `derendered`) and `source` when
available. On a referenced definition, `via` identifies the placement chain. Hoisted `def(...)` entries keep their
authored ancestor scopes and never inherit guidance from an unrelated root `<defs>`. The index is built on the first
query. Authored documentation stays out of SVG output, geometry and style hashes, and Scene snapshots. Editing source
text changes the source digest. File exports are available through [inspect](cli.md#inspect).

### Spatial predicates and physical inventory

One shared library of eight spatial predicates in physical millimeters powers `inspect` queries, `Policy` checks, and
unit tests:

- `distance(a, b, basis = "centerline")` (`basis` is `"centerline"` or `"ink"`)
- `pitch(a, basis = "centerline")` (perpendicular separation between parallel supporting lines, including clipped lines)
- `contains(a, b)`
- `overlaps(a, b?)` (pairwise within `a`, or between `a` and `b`)
- `occluded(a, b?)` (full ink coverage by a later occurrence)
- `aligned(a, axis, tol = 0.01)` (`axis` is `"x"` or `"y"`)
- `spacing(a, axis)` (`axis` is `"x"` or `"y"`)
- `clearance(a, box = "trim", basis = "centerline")` (`box` is `"inner"`, `"trim"`, or `"bleed"`, negative on overflow)

A selector returns occurrences in document order. Binary predicates return records for each distinct pair. Within one
selection, visit each unordered pair once. Empty matches yield an empty result. A required Check with no target fails.
Measure minimum geometric distance and inclusive containment. Boundary contact has distance zero and does not constitute
overlap. A box can rule out a hit. Intersect actual shapes to establish one. If required geometry or stroke width for
`"ink"` basis remains unavailable, report `needs-dom`.

Each pair record identifies the occurrences by their `stableKey` values in `a` and `b`. Visit the first selector in
document order and then the second selector in document order for each match. Skip self-pairs and keep the first
occurrence of each unordered pair. Reject queries that produce more than 200,000 pairs.

- `distance` returns `distance`. Use the region inside a closed shape and the segments of an open shape. For `"ink"`,
  use the painted region. Return `null` if either region is empty.
- `contains` returns `contains`. It is true if the first shape covers all of the second shape, including its boundary.
- `overlaps` returns `overlaps`. It is true if the interiors intersect. For two segments, a crossing or a shared span
  counts as overlap. A shared endpoint alone does not.

- `occluded` returns `occluded`. It is true when the second occurrence paints opaque ink over all ink of the first
  occurrence later in document order. Omit the second selector to compare earlier and later members of one selection.
  Respect holes in strokes and group opacity. A partially covered target remains visible. Report `"needs-dom"` if
  geometry, masks, compositing or the union of several painted regions prevents a decision.

Boolean results are false for an empty shape. If the available measurements cannot decide a pair, set its result field
to `"needs-dom"`. Keep the results for the other pairs.

For an ellipse or a single Bézier or arc segment, measure the gap in the coordinate system of the test line. Check where
the curve crosses the segment and where the perpendicular distance reaches an extremum. If the projection extends beyond
the segment, also check the distances to both endpoints. A tangent has zero gap. A segment inside an ellipse overlaps
the ellipse. For containment in a convex polygon, test the extrema against the inward side of each edge.

For a disk or ring, check the nearest and farthest points on the curve relative to the center. Include the interior of a
closed ellipse. For two curves, use the distance between their bounding boxes only if points on both curves attain that
distance. For a filled ellipse with a uniform solid stroke, include half the stroke width in the ink extent. For a
group, compare each member with the other target. Keep the result unknown if an unresolved member can change it.

For `pitch`, select one family of straight segments at a time. Expand a selected group or placement to its segments.
Require at least two distinct supporting lines. Compare directions modulo 180° with a maximum spread of 0.001°. Use the
longest segment's unit normal (first in document order on ties). Project segment midpoints onto that normal, sort the
offsets, and measure successive gaps. Collinear fragments on the same line count once. Clipping can shorten a segment
without changing its supporting line. For `ink`, omit hidden and unpainted strokes. Each selected occurrence must
contribute a stroke. Measure the clear gap between adjacent projected stroke edges, with zero for touching or
overlapping ink. If the required edges are unknown, report incomplete evidence.

Use the nominated center coordinate for alignment and axis-sorted `spacing`. Alignment compares the extreme difference
to the inclusive tolerance. Spacing returns successive differences in sorted order. Both require two or more matches.
`clearance` returns the smallest signed gap from each selected geometry or ink bound to the four box edges. Print margin
Checks default to `"ink"` basis.

`aligned` returns a boolean. `spacing` returns gaps in millimeters. Both return `[]` for an empty selection and
`"needs-dom"` if geometry is unknown. `clearance` returns one result per occurrence in document order. Each result is a
signed distance in millimeters, `null` for a known empty bound, or `"needs-dom"` for an unknown bound.

Use `scene.localBounds("#id", { slant: 35 })` to measure a definition in source user units. The result is a read-only
`{ x, y, width, height }` rectangle. The query includes the element's transform, its children and referenced geometry.
It excludes ancestor transforms, placement outside the definition, stroke thickness and clipping. The root viewport
resolves percentages. The optional slant in degrees must be strictly between −90 and 90. The default is zero. The query
measures the transformed curves in coordinates `(x + y * tan(slant), y)`. The width is the horizontal span between two
parallel lines at the given slant from vertical. A missing ID, empty subtree or unknown geometry raises `RangeError`.
The Scene caches the result by ID and slant on demand. The query does not add occurrences to snapshots.

Use `scene.localSize("#id", { slant: 35, precision: 3 })` for the width and height in source units. It uses the same
geometry, slant and cache as `localBounds`. By default, it returns both extents at full precision. Set `precision` to an
integer from 0 through 100 to round each extent once with the
[numeric precision rule](drawing.md#tsx-runtime-and-vnode-tree). This leaves the cached bounds and the output precision
unchanged. Apply spacing factors and placement scales to the result. See
[Measure a definition](authoring.md#measure-a-definition) for examples with and without slant.

`scene.inventory()` converts all five `Canvas` units to physical millimeters and reports three profiles: plotter
centerlines (`penDown`, `penUp`, `penLifts`, `passes`), laser cuts (`closedCount`, `openCount`, `cutLength`,
`duplicateSegments`, `nearClosedCount`), and print appearance (`minStroke`, `minMargin`, `swatches`, `inkBounds`). When
`Profile` changes, `inventory()` refreshes even with an unchanged `geometryHash`.

The result has three fields, `plotter`, `laser`, and `print`. Both `plotter` and `laser` follow visible strokes. Fill
alone contributes only to `print`. List distinct paint values in `swatches` in order of first use, with fill before
stroke. Measure `minMargin` from the ink bounds to trim. A negative margin indicates overflow. Use `null` for the
minimum stroke width when there are no strokes, and for the margin and bounds when there is no ink. Set each measurement
that cannot be determined to `"incomplete"`. Keep independent measurements available.

Traverse visible placements in document order. For plotter travel, follow each visible stroked subpath in order, count
each pen-down run as a pass and each lift between runs once. Include pen-up travel between runs only. Apply dashes and
clipping to plotted runs. For cuts, measure centerlines before dash styling. Count a closing command as a segment. Count
duplicate segments beyond the first in either direction. Report an open subpath as near-closed at an endpoint distance
of at most 0.01 mm. Bound total numerical length error per path to 0.001 mm. If the bound cannot be met, mark that
metric incomplete. Print uses visible ink after clipping and styling.

On circular arcs, measure plotted dashes along the arc and pen-up travel along each chord. For rectangular clips, split
runs where they cross the boundary. Keep the original traversal order and count repeated cuts in either direction. Test
the centerline and the painted extent separately. For other curves, bound the length deficit and the position error at
dash boundaries during subdivision. Split Béziers and elliptical arcs at clip intersections. Include the hidden
intervals when advancing the dash pattern. Divide the original segment's error allowance among its intervals. If the
remaining error can change the pass count at a clip boundary or the end of a subpath, report incomplete pass counts,
lifts, and pen-up travel. Retain the pen-down length when it meets the tolerance.

To respect agent context windows, `inspect` supports three token-budgeted tiers: concise `brief` (~300 tokens default,
reporting canvas boxes, revision, node and anchor counts, `boundsKind` summary, unresolved counts and Check counts),
`anchors` (summarizing numbered keys), and `nodes` (expanding the queried subtree with full `stableKey`, `fillable`,
`strokeWidthLocked`, optional `strokeWidthParam`, boxes, and `boundsKind`). `scene.subtree(selector)` uses the
occurrence hierarchy, including placements. The [trace query](cli.md#inspect) follows the parent chain and reports a
binding only when the author supplied it. `scene` exposes resolved `<Handle />` positions and guides for parametric
renders while solver callbacks stay in `matrix`. The CLI and root facade route `inspect INPUT matrix` directly to
`matrix` so static SVG inspection stays independent of parametric execution.

## Policy, Check, and Finding

Constraints separate reusable production policies from drawing-local invariants. `matrix` holds the minimal structural
declaration types (`Check`, `Finding`, and the `Policy` interface shape) beside `SVG(...)` and `matrix(...)`, while
`audit` uses those same types to own built-in Policies, `.extend(...)`, execution, whole-set evaluation, and safe-patch
validation:

- **Reusable `Policy` profiles:** `policy.print`, `policy.plotter`, and `policy.laser` expose composable builders
  (`minStroke`, `maxStroke`, `minMargin`, `withinCanvas`, `noFill`, `maxTravel`, `minContrast`, `noOverlap`,
  `noOcclusion`, `noDuplicates`, `hierarchy`, `check`) with `.extend({ override, add, disable })`.
- **Single-render Checks (`scope: "scene"`).** Each callback receives `{ params, scene, style }` for one render.
  Drawing-local `checks`, such as minimum perpendicular slant clearance, accept only this scope. A Policy can run the
  same Check on each cell independently.
- **Whole-set Checks (`scope: "matrix"`).** After expansion and per-cell evaluation, `audit` calls each such Policy
  Check once with a read-only list of `{ variantId, params, profile, scene, style }` records in expansion order. Each
  record contains the effective inputs and measured Scene for that cell. For example, a Check can compare a slot on one
  part with a tab on another. Report the returned Finding in `setFindings`. A single-cell replay lacks the other cells
  and cannot certify a whole-set Check.

- **Data-only saved Checks (`sumi.checks/1`):** Persistent user or review Check files stay limited to three serializable
  spatial relations (`perpendicularPitch`, `equalSpacing`, and `minInkClearance`). The `audit` module defines their
  schema and uses the strict JSON `codec` in `core`. Call `decodeChecks(value)` from `@elifba/sumi/audit` to obtain the
  scene Checks for `verify`. Reject unknown keys, missing required fields, non-finite numbers, and unsupported
  `schemaVersion` values. An empty `checks` array is valid and adds no Checks. Keep host callbacks in compiled TSX or TS
  modules, never in JSON Check data.

  Each entry requires non-empty strings `id` and `title`, a `relation`, and one of two forms of `targets`. The minimum
  number of distinct occurrences is 2 for `perpendicularPitch`, 3 for `equalSpacing`, and 1 for `minInkClearance`.

  - `{ "kind": "fixed", "keys": string[] }` requires unique, non-empty `stableKey` values. Reject lists shorter than the
    relation minimum. On each run, fail the Check if any key is missing or ambiguous.
  - `{ "kind": "group", "selector": string, "minCount"?: integer, "keys"?: string[] }` accepts one
    [inspect selector](cli.md#inspect) (ID, ID pattern, class, or exact occurrence path). Reject other syntax. The
    optional `minCount` defaults to the relation minimum. Reject smaller values. On each run, fail the Check if fewer
    than `minCount` distinct occurrences match, even if the group is nonempty. To compare membership, copy the approved
    Finding's `targets` into `keys`. Require at least `minCount` distinct keys. Continue to measure every current match,
    including new members.

  When either form supplies `keys`, report `Finding.membership.added` in document order and `Finding.membership.removed`
  in saved order. Empty arrays mean that the sets match. A group can change membership and still pass the relation and
  minimum count. Each run compares with the saved keys. It never updates them. Omit `membership` for groups without
  saved keys.

  Each relation accepts only its own fields.

  - `perpendicularPitch` requires `basis` (`"centerline"` or `"ink"`), finite `nominal > 0`, and finite
    `tolerance >= 0`. Reject `axis`, `box`, and `min`. Fail if the selected segments do not form a parallel family with
    at least two distinct lines. Report each successive `pitch` gap. Every gap must satisfy
    `abs(gap - nominal) <= tolerance` at full precision.
  - `equalSpacing` requires `axis` (`"x"` or `"y"`) and finite `tolerance >= 0`. Reject `basis`, `box`, `nominal`, and
    `min`. Use `spacing(a, axis)` to obtain at least two successive gaps. Report the largest gap minus the smallest gap
    in millimeters in `Finding.measured`. Compare at full precision. The Check passes if this range is at most
    `tolerance`. For gaps of 10 and 10.015 mm, the range is 0.015 mm, which fails at 0.01 mm.
  - `minInkClearance` requires `basis` equal to `"ink"`, `box` (`"inner"`, `"trim"`, or `"bleed"`), and finite `min`.
    Reject `axis`, `nominal`, and `tolerance`. Report the smallest signed ink clearance across the selection. Pass if it
    is at least `min` at full precision.

  Every saved Check runs per scene (including on every cell under `--matrix`) and emits `pass`, `fail`, or `needs-dom`.
  Reject duplicate `id` values within one file, across repeated `--checks` files, or colliding with any active `Policy`
  or drawing-local `Check` ID.

  ```json
  {
    "schemaVersion": "sumi.checks/1",
    "checks": [
      {
        "id": "slant-pitch",
        "title": "Keep slant pitch at 6 mm",
        "relation": "perpendicularPitch",
        "targets": { "kind": "group", "selector": ".angle", "minCount": 2 },
        "basis": "centerline",
        "nominal": 6,
        "tolerance": 0.01
      },
      {
        "id": "dot-spacing",
        "title": "Keep horizontal dot spacing equal",
        "relation": "equalSpacing",
        "targets": { "kind": "fixed", "keys": ["#dot-1", "#dot-2", "#dot-3"] },
        "axis": "x",
        "tolerance": 0.01
      },
      {
        "id": "frame-margin",
        "title": "Keep frame ink clearance to trim",
        "relation": "minInkClearance",
        "targets": { "kind": "fixed", "keys": ["#frame"] },
        "basis": "ink",
        "box": "trim",
        "min": 2
      }
    ]
  }
  ```

Import `check`, `policy`, `verify`, and `verifySet` from `@elifba/sumi/audit`. A Check declares `id`, `title`, `scope`,
optional `thresholds`, and a `run` method. Return `status`, `targets`, `detail`, and `measured: { value, unit }` from
`run`. Use a number for one measurement, a list for successive gaps, or `null` for an unavailable measurement. The
engine assigns the Finding ID. The callback can propose patches. Only the engine can certify them as safe.

Use `policy(checks)` to create a Policy. To extend it, supply Checks in `add` or `override` and IDs in `disable`. Call
`verify({ params, scene, style }, { checks, policy })` for each render. Use serialized Params and effective Style
overrides. Call `verifySet(cells, policy)` once after all cells render. A single render lists the whole-set Check IDs in
`uncertifiedChecks`.

Use Check IDs as Policy keys. Reject duplicate additions, unknown overrides or disables, and conflicting operations. The
default print Policy requires ink within bleed. The plotter Policy adds `noFill` to containment. The laser Policy
requires containment and zero duplicate segments. Device-specific thresholds require explicit values in the Policy.
Report the effective Checks, thresholds, and any `relaxedFrom` override or disabled baseline check provenance with each
run so silent threshold relaxation cannot hide a regression.

Import the builders from `@elifba/sumi/audit`. Use `withinCanvas(box)` for ink clearance to a sheet box. It defaults to
`bleed`. Use `noFill()` for visible fills and `noDuplicates(max)` for cuts. The default maximum is zero.
`minStroke(mm)`, `maxStroke(mm)`, and `minMargin(mm)` use physical widths and the signed ink margin to trim.
`maxTravel(mm)` limits pen-up travel. `noOverlap(a, b)` uses the Scene geometry predicate. Omit `b` to compare the
members of one selection. `noOcclusion(a, b?)` fails for a fully covered pair. Both Checks fail if a selector matches no
targets. If no pair fails and coverage remains uncertain, report `needs-dom`.

`hierarchy(primary, secondary, ratio)` compares the narrowest primary stroke with the widest secondary stroke. Supply
selectors for stroked marks. `minContrast(ratio, background)` compares the relative luminance of each print swatch with
the specified background. It accepts opaque three- or six-digit hexadecimal sRGB colors, `black`, and `white`. Other
swatches require more evidence. This Check compares the palette before compositing.

Use `policy.compose(...policies)` to combine requirements. Built-in Checks with the same definition and thresholds can
share an ID. For custom Checks, use the same callback and declaration to share an ID.

Every `Finding` includes a stable `id` across runs, `title`, `status` (`pass`, `warn`, `fail`, `needs-dom`), `measured`
with units, `targets`, and plain `detail`. `targets` holds `stableKey[]`, `variantId[]`, or `<variantId><stableKey>`
entries. Optional `suggest` patches use `[{ label, patch: { params?, profile?, style? }, safe }]`. Verification reports
list which checks ran and treat `needs-dom` as an incomplete outcome for unattended checks.

Identify a Finding by Check ID, scope, and target keys independently of measured values. Bind each suggestion to the
evaluated revision and target set. A Check must define a measurable improvement criterion to permit a partial repair.
Otherwise only clearing the Finding qualifies. The optional `improves(before, after)` method receives the two `measured`
records. Return `true` for an improvement. The engine requires the same Finding ID, the same unit, and different
non-null values before it accepts a partial repair.

**Safe patch proof:** A `safe: true` patch must prove four invariants in memory:

1. The original `Finding` improves or clears.
2. Every active `Lock` holds.
3. Every affected Drawing and Matrix Check runs. The repair causes no new failures.
4. All required measurements and both output digests are available. Combined `--fix` patches re-verify together against
   the final state, bound to the evaluated revision and target `Variant` set.

Test each suggestion independently. For each Finding, use the first safe suggestion in the combined repair. For combined
repairs, compare writes to the same input on the same owner. A cell owns its local Params, Profile selection, and Style
overrides. Identify it by its original `variantId`. A shared assembly Param belongs to the assembly. Compare Style
writes by selector and property. Identical writes to one input apply once. Different values for one input invalidate the
entire repair. For example, independent cells can set their own `width` to 60 and 90, but two parts cannot assign those
values to the same shared `width`.

Use `repair(initial, apply, shared)` from `@elifba/sumi/audit` to test suggestions. The initial review has `cells`,
`setFindings`, and `complete`. Each cell supplies its original `id`, active `checks`, `findings`, and `provenance`. Use
an empty ID for a standalone Drawing. Set `shared` for an assembly. A whole-set suggestion can change shared Params
across all parts. For local changes, its targets must identify one cell.

The asynchronous `apply` callback receives a map of cell IDs to merged patches. Start each trial from the original
inputs. Return a new review in the original order. Set `complete` only when all required Checks ran and all Locks hold.
Return the final `state` to the caller only after the combined proof. The result also includes `patched`, the set of
individually `safe` suggestions from the original review, and a `rejection` message if the combined trial failed.

## Lock

A `Lock` protects confirmed work against unintended drift. Both `SemanticDiff` and `verify` report a proven breach as
`lock-violation`.

Call `diff(a, b, { locks: ["#frame"] })` from `@elifba/sumi/audit` to check an element. Each side contains
`{ snapshot, provenance }`. Use `null` for unavailable Provenance. The library throws `BaselineError` if side A cannot
establish a requested Lock. An unguarded comparison accepts two snapshots without Provenance.

Use `checkLocks(a, b, targets)` from `@elifba/sumi/audit` to check only the protected targets. The result contains
`lockViolations` and an `incomplete` flag. Missing measurements outside the protected subtrees do not affect this flag.

The caller supplies `audit` with a `SceneSnapshot` and the corresponding `Provenance` as separate parts of the baseline.
The snapshot contains ordered, full-precision document geometry, topology, placement keys, and resolved Style. The
caller can also supply immutable inputs that reproduce both parts. A target string alone cannot establish a baseline.
For `verify --lock`, supply the reference with `--baseline`. For `diff`, side A supplies it. Report `missing-baseline`
if side A lacks the target, its Provenance, or the evidence needed for that Lock. A bare snapshot or reopened SVG alone
cannot supply Provenance. If side B lacks a required measurement or digest, report incomplete coverage. An observed
removal or ambiguous match on side B is a violation.

- **Element.** A `stableKey` such as `#frame` protects the element and its descendants. Compare corresponding geometric
  points, including control points, in document millimeters before display rounding. Use the largest Euclidean
  displacement. At most 0.01 mm passes. A 0.011 mm move fails. Compare path commands, arc flags, and connectivity as
  topology. Changed topology fails even at equal bounds. Compare arc centers and axis vectors as geometry. Appearance
  changes alone pass.
- **Variant.** A `variantId` protects that cell against any change to either full digest. Resolve the same ID on both
  sides of a Matrix comparison. Comparing two different cells never substitutes one for the other.
- **Scoped element.** A `variantId` followed by the `stableKey`, such as `front#cut_outline` or `front/svg/path[0]`,
  protects that occurrence within one cell. Anonymous targets require evidence of unchanged correspondence. Reject an
  unscoped element on a whole Matrix.

## Semantic Diff

Semantic comparison runs against side `A` as baseline in four modes:

1. **`variant`:** Compare two variants `A` and `B` inside a `Matrix` in physical document coordinates.
2. **`baseline`:** Compare current output against another render, a stored `SceneSnapshot`, saved SVG, Git revision, or
   replayable `Variant` plus the original source and dependencies. A saved SVG supplies only recoverable evidence.
   Return `missing-baseline` for a bare hash or for missing data required by a requested Lock.
3. **`sequence`:** Step across consecutive ordered members of a `Matrix`.
4. **`inkscape`:** Compare two documents when either or both are external SVGs ingested via `Derender`. An explicit
   baseline takes precedence over this mode.

Pass the mode in the optional third argument of `diff(a, b, { mode, locks })`. The defaults are `"baseline"` and an
empty Lock list. Call `decodeDiff(value)` from `@elifba/sumi/audit` or `@elifba/sumi/wire` to validate a parsed result.

The `SemanticDiff` result provides:

- `schemaVersion: "sumi.diff/1"` and the selected `mode`.
- Top-level `verdict`: `lock-violation` (highest precedence), `incomplete`, `geometry-changed`, `style-only`, or
  `identical`.
- Identity and size booleans: `sameGeometry`, `sameStyle`, and `sizeDiff`. Leave `sameGeometry` or `sameStyle` unset
  when incomplete evidence prevents verification rather than coercing `true` or `false`.
- `lockViolations`: `[{ target, reason }]` where `reason` is
  `"moved" | "geometry-changed" | "removed" | "style-changed" | "ambiguous" | "missing"`.
- Six `stableKey`-keyed delta groups using per-occurrence geometry and style comparison (`moved` (`dx`, `dy`),
  `geometryChanged` (`dw`, `dh`, `detail`), `styleOnlyChanged` (before and after stroke, fill, and width), `added`,
  `removed`, `unchanged`) plus a seventh `unresolved` list for targets lacking verifiable geometry, baseline data, or
  unambiguous key correspondence.
- `beforeBounds` and `afterBounds` (`x`, `y`, `width`, `height`, or `null` when absent or `unknown`) on each delta
  record (`removed` has a null next box and `added` has a null previous box).

Each delta list contains records with a `stableKey`. A key occurs in only one list. Keep side A document order for
matched and removed records and side B order for additions. Use millimeters for `dx`, `dy`, `dw`, and `dh`. Each
`styleOnlyChanged` record contains `before` and `after` objects with `stroke`, `fill`, and `strokeWidth`. Use `null` for
each unavailable value. Give the reason for an unresolved comparison in `detail`.

Classify matched geometry changes before Style changes. A pure translation goes in `moved`. Other geometry edits go in
`geometryChanged`, even at identical bounds. Preserve simultaneous Style changes in the record's detail. Unmatched keys
produce `added` or `removed` even for a pure ID rename. Place targets with unknown extents, missing baseline slices, or
unresolved DOM metrics in `unresolved` rather than `unchanged`. Compare physical trim dimensions for `sizeDiff`. Choose
the verdict in strict precedence order: `lock-violation > incomplete > geometry-changed > style-only > identical`. Keep
verified per-occurrence deltas and lost anchor correspondence visible even when document projections match. Unchanged
nodes never absorb unexplained document drift.

## Handle interaction

A parametric `Drawing` declares direct canvas grips inside `render()` via `<Handle />` (`matrix` layer, excluded from
exported SVG, `geometryHash`, and `styleHash`):

```tsx
type NumericParamKey<P> = {
  [K in keyof P]-?: P[K] extends number ? (number extends P[K] ? K : never) : never
}[keyof P] &
  string

type Vary<K extends string> = {
  [A in K]: readonly [A] | readonly [A, Exclude<K, A>]
}[K]

type DragEvent<P> = {
  readonly ptr: Point
  readonly start: { readonly ptr: Point; readonly params: Readonly<P> }
  readonly delta: Point
}

type HandleProps<P> = {
  id: string
  at: Point
  guide?: Line & { curve?: Bezier | Arc }
  label?: string
} & ({ vary: Vary<NumericParamKey<P>>; solve?: never } | { solve: (drag: DragEvent<P>) => Partial<P>; vary?: never })
```

The second argument of `render` supplies a Handle component bound to its decoded Param type `P`. Only numeric builders
qualify for `vary`. Literal numeric enums stay discrete. Enforce this rule at runtime too.

Read `scene.handles` to draw the grips. Each entry has a resolved `id`, a position `point` in document millimeters, and
the optional `label`, `guide`, and `vary` parameter names. Supply the guide endpoints `from` and `to` in local
coordinates. For a curve, pass a [quadratic Bézier, cubic Bézier or arc](drawing.md#two-dimensional-geometry) in
`curve`. The resolved guide uses the same `from`, `to`, `bezier`, and `arc` fields as a
[path segment](#scene-and-scenesnapshot). Solver functions stay in `matrix`. Keep these controls out of the saved
SceneSnapshot.

`<Handle />` resolves relative scope IDs (`./`, `../`), inherits enclosing `<g transform>` matrices so `at` and
`DragEvent.ptr` stay in local coordinates, and fails `Validate` on duplicate handle IDs:

- **`vary` mode:** Names 1 or 2 distinct numeric `Param` keys without inverse math. Sumi solves drags via bounded,
  warm-started damped Gauss-Newton over forward evaluation, using continuous trials with final rounding for `int` and
  `step` parameters. If a Drawing requires an integer during a trial, the solver interpolates the Handle position
  between adjacent integer samples. It validates the final rounded value against the Drawing.
- **`solve` mode:** Receives frozen drag `start` (`ptr` and `params`) plus `delta` to compute multi-parameter
  constraints or locked ratios.
- **Safety and thin clients:** `solveHandle` lives in `matrix` alongside `<Handle />`. Sumi validates runtime patches
  and clamps interactive results to `min`, `max`, `step`, and `int`. On singular transforms, non-finite results, or
  non-convergence, it keeps the last valid state. Thin clients call `solveHandle(target, id, point, start)`. The target
  includes the source identity and revision. Send the same `start: { pointer, params }` on each request. The host
  freezes the initial local-to-document transform and maps both pointers through its inverse. Local `delta` equals
  current minus initial pointer. The host retains solver functions. Ignore stale responses and cancel the gesture on
  revision change or missing Handle. Preview updates share the starting revision until commit.

On the host, resolve the source identity to a loaded Drawing or Matrix. Pass `{ drawing, revision }` or
`{ matrix, variantId, revision }` to `solveHandle` from `@elifba/sumi/matrix`. Use a nonempty string for the revision.
If the host selected a Profile, include `profile`. Supply all serialized Param values in `start.params`. The solver
calls `solve` with these same values. A `vary` drag preserves the offset between the pointer and the grip.

The result contains `revision`, `status`, and the complete `params`. On `ok`, use the new values for the preview. Pass
the last valid preview as `target.params` on the next call so that the numerical solver starts near that solution. On
`unchanged`, keep the previous values. On `cancelled`, stop the drag. The host compares revisions before it accepts a
result.

## FeedbackPacket

Use `decodeFeedback(value)` from `@elifba/sumi/wire`. For a blank sheet, supply `canvas` and omit `target`. For a
Review, supply the active target. A nested Variant must identify that same Drawing or Matrix cell. If you supply
`matrixScope` for a cell target, include that cell in `variantIds`. In a Diff, supply both targets in `diffIntent`. A
nested attention update must match the revision, surface and target on the indicated side.

`FeedbackPacket` is the transport-agnostic payload emitted by `iris` workbenches, tablet inputs, and live file watchers
(`Derender`). Blank `Draft` packets are valid without an active `Drawing`:

| Field                           | Surface source                              | Contents                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `target` / `canvas` / `variant` | Active scope                                | Source identity, sheet dimensions and active unit, optional effective Variant with Provenance                                                                                                                                                                                                                                                                                        |
| `draft`                         | Single `Draft`                              | Smoothed freehand strokes (semantic inks `guide`, `angle`, `fill`, optional `pressure` and `tilt`), grid-snapped seed shapes, and `underlay` calibration (`translate`, `scale`, `rotation`, point pairs, or 4-corner homography, `dpiHint`, `multiply`, `cleanScan`)                                                                                                                 |
| `review`                        | Single `Review`                             | Freehand marks, rectified `Proof` captures, or imported vector strokes (`.rm`), box regions with `SceneSnapshot` hits, stateful `open` or `resolved` pins (`stableKey`, `bounds`, `source`), `Name #id` suggestions, `<use>` candidate disambiguation context, and draft or confirmed data-only spatial constraint intents (`perpendicularPitch`, `equalSpacing`, `minInkClearance`) |
| `measurements`                  | Any tool                                    | Caliper segments (`from`, `to`, `distance`, `angle`), optional `basis` (`centerline` or `ink`), `kind` (`segment` or `pitch`), and linked `check`                                                                                                                                                                                                                                    |
| `matrixScope`                   | Matrix cockpit (`Pick`, `+Vary`, `+Rule`)   | Selected `variantIds[]`, proposed `Axis` sweeps, and `Rule` text changes with word diffs                                                                                                                                                                                                                                                                                             |
| `diffIntent`                    | Diff cockpit (`Pick Δ`, `Region`, `Decide`) | `a` and `b` target identities, `keys[]` (`side`, `stableKey`), `regions[]` (`side`, `x`, `y`, `width`, `height` in trim-relative document millimeters), and `intent` (`style-only`, `revert-delta`, `keep-a`, `accept-b`)                                                                                                                                                            |
| `locks`                         | Matrix / Diff / Single                      | Active `Lock` entries (`<stableKey>`, `<variantId>`, or `<variantId><stableKey>`, such as `#frame`, `front`, or `front#cut_outline`)                                                                                                                                                                                                                                                 |
| `liveAttention`                 | Live pointer and selection                  | Latest `LiveAttention` snapshot (`surface`, `cursor`, `penHover`, `hoveredStableKey`, active selections, open `questionPin` reply context, and optional `deskStream`)                                                                                                                                                                                                                |
| `directives`                    | Prompt & attachments                        | User directives, voice transcripts, and pinned `Param`, scene, `Finding`, `Variant`, or presentation-frame items                                                                                                                                                                                                                                                                     |

Feedback carries `surface` and `revision`. Use `target` for the active source identity (`{ drawing }`,
`{ matrix, variantId }`, `{ matrix }`, or `{ svg }`), `canvas` for sheet dimensions, and `variant` for optional full
effective inputs and Provenance. In a Diff, bind each `diffIntent` pick or region to side `A` or `B` even when both
sides share a `stableKey`. Each `keys` entry is `{ side, stableKey }`. Reject a missing side. Hosts keep the approved
scope and baseline, so an agent packet cannot broaden scope. Keep pin resolution (`open` or `resolved`) independent of
`detached`. On lost or ambiguous correspondence retain the original key, text, and any available box and source. Never
infer a new target from a source line alone.

`underlay` is source-agnostic across scanned files, clipboard images, overhead camera frames, public URLs, and local
watch folders. Client ingestion stays outside Sumi core protocol dependencies. Local bridges pass file references
instead of inline image blobs, and offline packets mark unavailable image references explicitly.

Use the following forms for optional entries. The exported `FeedbackPacket` type lists their fields.

- A stroke contains `points` and an optional `intent`. A sample has `x`, `y`, optional `pressure` from 0 to 1, and
  optional `tilt`. Each Draft shape has `kind` set to `line`, `rect`, or `circle`. For Underlay calibration, use `pairs`
  of `{ sourcePx, targetMm }` or a row-major nine-number `homography`.
- A Review can contain `strokes`, `captures` with `{ ref, tag }`, `regions` with optional `hits`, `pins`, and
  `constraints` with `{ status, check }`. Use the saved Check format for each `check` and measurement `check`.
- A Matrix scope can include `axes` with `{ name, values }` and `rules` with `{ id, before, after }`. Optional `words`
  entries carry `text` and a `kind` of `same`, `add`, or `remove`.
- Each directive carries `kind`. Use `prompt` or `voice` with `text`, or `pin` with `item` and `ref`.

## Agent visual overlay (`OverlayPacket`)

`sumi.overlay/1` patches support `params`, `profile`, named `style` edits, and selector `rules` overrides. Never
translate named fields to selector overrides by guesswork.

Use `decodeOverlay(value, active?)` from `@elifba/sumi/wire`. Supply the host's current
`{ surface, revision, target?, side? }` to reject stale or misdirected messages. Each primitive has a unique `id` within
the packet. Use `{ x, y }` for points and `{ x, y, width, height }` for `bounds`.

Communication across the canvas is bi-directional. Sumi defines `OverlayPacket` so agents emit ephemeral `Overlay`
primitives in trim-relative document millimeters without changing TSX source, exported SVG, `geometryHash`, or
`styleHash`:

| Primitive      | Purpose                                                                                                                           |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `callout`      | Highlights a `stableKey` or millimeter box with a ring, leader arrow, and high-contrast badge                                     |
| `dimension`    | Draws live millimeter calipers between two points or elements, for example to expose clearance deficits                           |
| `construction` | Shows temporary reference geometry, such as angle arcs, symmetry axes, or kerf fit lines                                          |
| `ghost`        | Renders dashed candidate geometry (`A`, `B`, or ordered batch cells) with optional `Variant` or saved Check patch payloads        |
| `questionPin`  | Anchors a clickable marker in trim millimeters with `options` or free-text replies to disambiguate `<use>` or overlapping targets |

Each packet carries a host-scoped `id`, `surface`, base `revision`, and `primitives`. Include the active `target` for a
Drawing, external SVG, or cell, and a `side` for a Diff. A blank Draft can display unbound annotations. Hosts discard
stale updates. For a ghost that edits inputs, use `patch` for one Variant or `cells` for an ordered list of
`{ variantId, patch }` entries under a `{ matrix }` target. Use the [suggestion patch](#policy-check-and-finding) shape.
Reject empty batches, duplicate or unknown cell IDs, and conflicting single-cell and batch forms. Resolve shared inputs
by owner under the same rules as repairs. Reject a change that affects a cell outside the approved scope. Keep saved
Check edits separate. Bind approval to the current revision, candidate, scope, and preview. Any change cancels approval.
On explicit Apply, recompute the combined result under the current Locks, Checks, and anti-relaxation provenance rules.
If a required Lock or Check fails on a batch Apply, commit none of the cells. For a repair, require the original Finding
to improve or clear. For a design alternative without a Finding, require the other three safety conditions. Apply never
edits source. Hosts expose `iris.overlay` operations to push, update, toggle, or clear an entry by ID.

Use `approvalKey(packet, candidateId, active)` to bind a host decision to one editable ghost. Add the current `preview`
identifier to the active scope. For a Matrix, also supply `matrix: { kind, variantIds, variantIds }` from the host.
Include every cell ID in `variantIds` and only approved IDs in `variantIds`. The function checks the affected cells,
including shared assembly Params. A saved Check for the whole Matrix requires at least one cell and approval for every
cell. To limit a Check to one cell, include its `variantId` in the target. The function returns a canonical comparison
string. Store it only on explicit approval. Before Apply, recompute it and require an exact match. The host still runs
all safety checks.

## Live attention stream (`LiveAttention`)

Use `decodeAttention(value, active?)` with the same active scope as `decodeOverlay`. A Diff update names one `side` and
its `target`. Supply `cycle` as `{ index, hits }` with a zero-based index. Each ordered `selections` entry has a `kind`
of `pick`, `region`, `measure`, or `lock`. Use `{ kind, ref }` for `deskStream`.

When a voice or computer-use agent assists the user live, companion workbenches (such as `iris`) stream compact deictic
context (`LiveAttention`) without screenshots. Updates scope to the active `surface`, `revision`, and target:

- Active surface (`single`, `matrix`, `diff`, or `pinboard`) and active `Drawing`, `Matrix`, or external `.svg` target
- Live `cursor`, decoupled `penHover`, `hoveredStableKey`, and any active `<use>` candidate cycle index and hits
- Ordered `Pick`, `Region`, `Measure`, and `Lock` targets so directional references resolve without ambiguity
- Optional `reply` (`{ overlayId, questionId, text }`) when answering an active `questionPin`, supplying context only
  without changing source or `Variant` state
- Two-gear physical `deskStream` updates: change-gated `preview` frames (0 fps at rest, 1 to 2 fps during speech or
  motion), on-demand full-resolution `keyframe` stills on hand settle or commit, and optional `composite` vector overlay
  frames. Live sessions emit only ephemeral `OverlayPacket` responses until explicit `Apply`.

## Wire examples

These are separate JSON messages. The last two share one interaction. All points use trim-relative millimeters. Draft
samples retain coordinates and optional normalized pressure. A calibrated Underlay maps source pixels to document
points. Missing assets retain their calibration.

```json
{
  "schemaVersion": "sumi.feedback/1",
  "unit": "mm",
  "surface": "single",
  "revision": "r1",
  "canvas": { "authoredUnit": "mm", "width": 210, "height": 297 },
  "draft": {
    "strokes": [
      {
        "intent": "guide",
        "points": [
          { "x": 10, "y": 20, "pressure": 0.4 },
          { "x": 30, "y": 20 }
        ]
      }
    ],
    "underlay": { "available": false, "translate": { "x": 10, "y": 20 }, "scale": 0.1, "rotation": 0 }
  }
}
```

```json
{
  "schemaVersion": "sumi.feedback/1",
  "unit": "mm",
  "surface": "single",
  "revision": "r2",
  "target": { "matrix": "laser-box.matrix.tsx", "variantId": "front" },
  "matrixScope": { "variantIds": ["front"] },
  "locks": ["front#cut_outline"],
  "review": { "pins": [{ "stableKey": "#old", "status": "open", "detached": true, "text": "Keep this gap." }] }
}
```

```json
{
  "schemaVersion": "sumi.feedback/1",
  "unit": "mm",
  "surface": "diff",
  "revision": "r3",
  "diffIntent": {
    "a": { "matrix": "laser-box.matrix.tsx", "variantId": "front" },
    "b": { "matrix": "laser-box.matrix.tsx", "variantId": "left" },
    "intent": "keep-a",
    "keys": [{ "side": "A", "stableKey": "#cut_outline" }],
    "regions": [{ "side": "A", "x": 10, "y": 8, "width": 15, "height": 12 }]
  }
}
```

```json
{
  "schemaVersion": "sumi.overlay/1",
  "unit": "mm",
  "id": "o2",
  "surface": "matrix",
  "revision": "r3b",
  "target": { "matrix": "laser-box.matrix.tsx" },
  "primitives": [
    {
      "kind": "ghost",
      "id": "A",
      "cells": [
        { "variantId": "front", "patch": { "params": { "width": 130 } } },
        { "variantId": "left", "patch": { "params": { "width": 130 } } }
      ]
    }
  ]
}
```

```json
{
  "schemaVersion": "sumi.overlay/1",
  "unit": "mm",
  "id": "o1",
  "surface": "single",
  "revision": "r4",
  "target": { "drawing": "copperplate.tsx" },
  "primitives": [
    { "kind": "ghost", "id": "A", "patch": { "params": { "slant": 60 } } },
    {
      "kind": "questionPin",
      "id": "q1",
      "point": { "x": 20, "y": 15 },
      "text": "Use the steeper slant?",
      "options": ["Show A", "Keep 55 deg"]
    }
  ]
}
```

```json
{
  "schemaVersion": "sumi.attention/1",
  "unit": "mm",
  "surface": "single",
  "revision": "r4",
  "target": { "drawing": "copperplate.tsx" },
  "cursor": { "x": 20, "y": 15 },
  "reply": { "overlayId": "o1", "questionId": "q1", "text": "Show A" }
}
```

A reply supplies context only. Apply requires a separate user action on the current candidate.

## CLI and MCP surface

The command-line contract, `svgx` shebang mode, JSON and JSON Lines output, diagnostic codes, exit codes, atomic file
writes, runtime loaders, and MCP stdio adapter live in the [CLI specification](cli.md).
