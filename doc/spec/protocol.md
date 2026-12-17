---
state: active
created: 2026-12-16
updated: 2026-12-17
---

# Protocol specification

This document specifies the client-agnostic `scene` measurement, `audit` verification, `Lock`, `SemanticDiff`, `matrix`
`solveHandle`, `wire` feedback and overlay packets, and CLI/MCP interfaces of `moyo`. Core drawing rules live in the
[Drawing specification](drawing.md), and variation models live in the [Matrix specification](matrix.md).

- [Ownership and boundaries](#ownership-and-boundaries)
- [Scene and SceneSnapshot](#scene-and-scenesnapshot)
- [Policy, Check, and Finding](#policy-check-and-finding)
- [Lock](#lock)
- [Semantic Diff](#semantic-diff)
- [Handle interaction](#handle-interaction)
- [FeedbackPacket](#feedbackpacket)
- [Agent visual overlay (`OverlayPacket`)](#agent-visual-overlay-overlaypacket)
- [Live attention stream (`LiveAttention`)](#live-attention-stream-liveattention)
- [Wire examples](#wire-examples)
- [CLI and MCP surface](#cli-and-mcp-surface)
- [Command inputs and results](#command-inputs-and-results)

## Ownership and boundaries

1. **Zero UI and zero embedded AI:** `moyo` contains no HTTP server, no workspace state machine, no LLM SDK, and no API
   key handling.
2. **Symmetric protocols:** Companion workbenches (`iris`), Playwright, thin external clients (such as tablet tools),
   and coding agents consume the exact same JSON structures produced by the CLI, `scene`, `matrix`, `audit`, and `wire`.
3. **Versioned payload contracts:** Every public payload (`SceneSnapshot`, `SemanticDiff`, `FeedbackPacket`,
   `OverlayPacket`, `LiveAttention`, and `Variant`) carries `schemaVersion`, shares `core`'s strict runtime JSON
   `codec`, and reports omitted-versus-empty fields and version mismatches explicitly. Internally, `core` keeps JSX,
   XML, `Style`, scope resolution, W3C tables, and the JSON `codec` separated. Each producer module owns its own
   lightweight schema module (`matrix` for `moyo.variant/1`, `scene` for `moyo.scene/1`, `audit` for `moyo.diff/1`, and
   `wire` for `moyo.feedback/1`, `moyo.overlay/1`, and `moyo.attention/1`). `wire` imports and re-exports each decoder
   directly from its owner's schema module so a thin client decoding a packet never initializes the renderer, handle
   solver, or an encoder, while browser DOM types stay confined to `moyo/dom`. Reject unsupported versions before
   applying updates. Omission supplies no information. An empty list explicitly reports no entries. Only documented
   nullable fields accept `null`. Decode Variants with the [Matrix schema](matrix.md#variant-and-provenance).

A host assigns an opaque `revision` to the active state. Change it on source, input, resource, or baseline changes.
Scope targets by revision and one source identity: `{ drawing }`, `{ matrix, variantId }`, `{ matrix }`, or `{ svg }`
when inspecting or reviewing an external `.svg` without `.tsx` source. A blank Draft has a revision and Canvas without a
source. A Diff records both targets. Its spatial updates name side `A` or `B`. Reject stale updates before mutation.

## Scene and SceneSnapshot

Every rendered `Drawing` or ingested SVG yields a structured inspection graph across four explicit assurance stages
without pixel reads on the headless path:

1. **`analytic` / `needs-dom` (browserless, [benchmark](../../PLAN.md#open-tasks)):** `inspectScene(vnode)` computes
   analytical bounds in document millimeters (`trim` top-left origin) with `bboxKind.geometry: "analytic"` for pure
   vector shapes. It builds physical `inventory`, evaluates `<Handle />` descriptors (`id`, `pos`, `label`, `guide`),
   publishes `Scene.canvas` forward and inverse transforms, and runs spatial predicates. Distinguish missing font
   metrics that `dom` enrichment can resolve from unsupported effects (such as arbitrary filters) that remain
   `incomplete`. Mark only affected kinds `unknown`, and return `needs-dom` on dependent Checks.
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
`strokeWidthParam` when explicitly bound). Report `geometryBboxMm`, `strokeBboxMm`, and `inkBboxMm` as `{ x, y, w, h }`
or `null`. The corresponding `bboxKind` record has `geometry`, `stroke`, and `ink` entries, each `analytic`, `dom`, or
`unknown`. Include normalized input and source fingerprints in `SceneSnapshot` so digests never mask stale inputs.
Distinguish an empty known bound from an unknown one by kind. Mark conservative bounds explicitly. Never certify a
result from an approximation that can change the decision.

Expand [placements](drawing.md#structural-ids-scope-and-stablekey) for measurement. Keep the definition link. Count each
painted leaf once. Keep hidden geometry available for Locks but omit hidden and construction-only content from
production totals. Intersect visible ink with clips and masks where supported. Propagate unknown extents only to
dependent results. Rerun affected Checks after DOM enrichment for the same revision.

### Spatial predicates and physical inventory

One shared library of seven spatial predicates in physical millimeters powers `inspect` queries, `Policy` checks, and
unit tests:

- `distance(a, b, basis = "centerline")` (`basis` is `"centerline"` or `"ink"`)
- `pitch(a, basis = "centerline")` (perpendicular separation between parallel supporting lines, including clipped lines)
- `contains(a, b)`
- `overlaps(a, b?)` (pairwise within `a`, or between `a` and `b`)
- `aligned(a, axis, tol = 0.01)` (`axis` is `"x"` or `"y"`)
- `spacing(a, axis)` (`axis` is `"x"` or `"y"`)
- `clearance(a, box = "trim", basis = "centerline")` (`box` is `"inner"`, `"trim"`, or `"bleed"`, negative on overflow)

A selector returns occurrences in document order. Binary predicates return records for each distinct pair. Within one
selection, visit each unordered pair once. Empty matches yield an empty result. A required Check with no target fails.
Measure minimum geometric distance and inclusive containment. Boundary contact has distance zero and does not constitute
overlap. A box can rule out a hit. Intersect actual shapes to establish one. If required geometry or stroke width for
`"ink"` basis remains unavailable, report `needs-dom`.

`pitch` verifies parallelism across matching segments within angular tolerance, requires at least two distinct
supporting lines, and measures perpendicular gap along line normals rather than endpoint distance. Use the nominated
center coordinate for alignment and axis-sorted `spacing`. Alignment compares the extreme difference to the inclusive
tolerance. Spacing returns successive differences in sorted order. Both require two or more matches. `clearance` returns
the smallest signed gap from each selected geometry or ink bound to the four box edges. Print margin Checks default to
`"ink"` basis.

`Scene.inventory()` converts all five `Canvas` units to physical millimeters and reports three profiles: plotter
centerlines (`penDownMm`, `penUpMm`, `penLifts`, `passes`), laser cuts (`closedCount`, `openCount`, `cutLengthMm`,
`duplicateSegments`, `nearClosedCount`), and print appearance (`minStrokeMm`, `minMarginMm`, `swatches`, `inkBoundsMm`).
When `Profile` changes, `inventory()` refreshes even with an unchanged `geometryHash`.

Traverse visible placements in document order. For plotter travel, follow each visible stroked subpath in order, count
each pen-down run as a pass and each lift between runs once. Include pen-up travel between runs only. Apply dashes and
clipping to plotted runs. For cuts, measure centerlines before dash styling. Count a closing command as a segment. Count
duplicate segments beyond the first in either direction. Report an open subpath as near-closed at an endpoint distance
of at most 0.01 mm. Bound total numerical length error per path to 0.001 mm. If the bound cannot be met, mark that
metric incomplete. Print uses visible ink after clipping and styling.

To respect agent context windows, `inspect` supports three token-budgeted tiers: concise `brief` (~300 tokens default,
reporting canvas box, anchors summary, node counts, `bboxKind` summary, and unresolved targets), `anchors` (summarizing
`<Repeat>` runs like `#slant-row-0..9`), and `nodes` (expanding only the queried subtree with full `stableKey`,
`fillable`, `strokeWidthLocked`, optional `strokeWidthParam`, boxes, and `bboxKind`). `scene` exposes resolved
`<Handle />` positions and guides for static and single-variant trees while solver callbacks stay in `matrix`. The CLI
and root facade route `inspect INPUT matrix` directly to `matrix` so static SVG inspection stays independent of
parametric execution.

## Policy, Check, and Finding

Constraints separate reusable production policies from drawing-local invariants. `matrix` holds the minimal structural
declaration types (`Check`, `Finding`, and the `Policy` interface shape) beside `drawing(...)` and `matrix(...)`, while
`audit` uses those same types to own built-in Policies, `.extend(...)`, execution, whole-set evaluation, and safe-patch
validation:

- **Reusable `Policy` profiles:** `builtin.print`, `builtin.plotter`, and `builtin.laser` expose composable builders
  (`minStroke`, `maxStroke`, `minMargin`, `withinCanvas`, `noFill`, `maxTravel`, `minContrast`, `noOverlap`,
  `duplicateSegments`, `hierarchy`, `check`) with `.extend({ override, add, disable })`.
- **Single-render Checks (`scope: "scene"`).** Each callback receives `{ params, scene, style }` for one render.
  Drawing-local `checks`, such as minimum perpendicular slant clearance, accept only this scope. A Policy can run the
  same Check on each cell independently.
- **Whole-set Checks (`scope: "matrix"`).** After expansion and per-cell evaluation, `audit` calls each such Policy
  Check once with a read-only list of `{ variantId, params, profile, scene, style }` records in expansion order. Each
  record contains the effective inputs and measured Scene for that cell. For example, a Check can compare a slot on one
  part with a tab on another. Report the returned Finding in `setFindings`. A single-cell replay lacks the other cells
  and cannot certify a whole-set Check.

- **Data-only saved Checks:** Persistent user or review Check records stay limited to three serializable spatial
  relations (`perpendicularPitch`, `equalSpacing`, and `minInkClearance`). Each saved Check states explicit target
  membership (`fixed` exact keys or `group` selector pattern), millimeter limit or tolerance, `basis` (`"centerline"` or
  `"ink"`), and optional `box` (`"inner"`, `"trim"`, or `"bleed"`). Keep host callbacks in compiled TSX/TS modules,
  never in JSON Check data.

Use Check IDs as Policy keys. Reject duplicate additions, unknown overrides or disables, and conflicting operations. The
default print Policy requires ink within bleed. The plotter Policy adds `noFill` to containment. The laser Policy
requires containment and zero duplicate segments. Device-specific thresholds require explicit values in the Policy.
Report the effective Checks, thresholds, and any `relaxedFrom` override or disabled baseline check provenance with each
run so silent threshold relaxation cannot hide a regression.

Every `Finding` includes a stable `id` across runs, `title`, `status` (`pass`, `warn`, `fail`, `needs-dom`), `measured`
with units, `targets`, and plain `detail`. `targets` holds `stableKey[]`, `variantId[]`, or `<variantId><stableKey>`
entries. Optional `suggest` patches use `[{ label, patch: { params?, profile?, style? }, safe }]`. Verification reports
list which checks ran and treat `needs-dom` as an incomplete outcome for unattended checks.

Identify a Finding by Check ID, scope, and target keys independently of measured values. Bind each suggestion to the
evaluated revision and target set. A Check must define a measurable improvement criterion to permit a partial repair.
Otherwise only clearing the Finding qualifies.

**Safe patch proof:** A `safe: true` patch must prove four invariants in memory:

1. The original `Finding` improves or clears.
2. Every active `Lock` holds.
3. Zero new failures appear across affected `Drawing` and `Matrix` checks.
4. No required measurement is `needs-dom`. Combined `--autofix` patches re-verify together against the final state,
   bound to the evaluated revision and target `Variant` set.

## Lock

A `Lock` protects confirmed work against unintended drift (reported as `lock-violation` in `SemanticDiff` and `verify`):

The caller supplies `audit` with a `SceneSnapshot` and the corresponding `Provenance` as separate parts of the baseline.
The snapshot contains ordered, full-precision document geometry, topology, placement keys, and resolved Style. The
caller can also supply immutable inputs that reproduce both parts. A target string alone cannot establish a baseline.
For `verify --lock`, supply the reference with `--baseline`. For `diff`, side A supplies it. Report `missing-baseline`
if the available evidence cannot establish the requested Lock.

- **Element.** A `stableKey` such as `#frame` protects the element and its descendants. Compare corresponding geometric
  points, including control points, in document millimeters before display rounding. Use the largest Euclidean
  displacement. At most 0.01 mm passes. A 0.011 mm move fails. Compare path commands, arc flags, and connectivity as
  topology. Changed topology fails even at equal bounds. Compare arc centers and axis vectors as geometry. Missing,
  removed, or ambiguously matched targets fail. Appearance changes alone pass.
- **Variant.** A `variantId` protects that cell against any change to either full digest. Resolve the same ID on both
  sides of a Matrix comparison. Comparing two different cells never substitutes one for the other.
- **Scoped element.** A `variantId` followed by the `stableKey`, such as `front#cut_outline` or `front/svg/path[0]`,
  protects that occurrence within one cell. Anonymous targets require evidence of unchanged correspondence. Reject an
  unscoped element on a whole Matrix.

## Semantic Diff

Semantic comparison runs against side `A` as baseline in four modes:

1. **`variant`:** Compare two variants `A` and `B` inside a `Matrix` in physical document coordinates.
2. **`baseline`:** Compare current output against a stored `Scene` snapshot, saved SVG, Git revision, or replayable
   `Variant` plus the original source and dependencies. A saved SVG supplies only recoverable evidence. Return
   `missing-baseline` for a bare hash or for missing data required by a requested Lock.
3. **`sequence`:** Step across consecutive ordered members of a `Matrix`.
4. **`inkscape`:** Compare a `Drawing` output against an external Inkscape or Adobe Illustrator SVG ingested via
   `Derender`.

The `SemanticDiff` result provides:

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
- `prevBboxMm` and `nextBboxMm` (`x`, `y`, `w`, `h`, or `null` when absent or `unknown`) on each delta record (`removed`
  has a null next box and `added` has a null previous box).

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
  [K in keyof P]-?: P[K] extends number ? (number extends P[K] ? K : never) : never;
}[keyof P] &
  string;

type Vary<K extends string> = {
  [A in K]: readonly [A] | readonly [A, Exclude<K, A>];
}[K];

type DragEvent<P> = {
  readonly ptr: Point;
  readonly start: { readonly ptr: Point; readonly params: Readonly<P> };
  readonly delta: Vec;
};

type HandleProps<P> = {
  id: string;
  at: Point;
  guide?: Geometry;
  label?: string;
} & ({ vary: Vary<NumericParamKey<P>>; solve?: never } | { solve: (drag: DragEvent<P>) => Partial<P>; vary?: never });
```

The second argument of `render` supplies a Handle component bound to its decoded Param type `P`. Only numeric builders
qualify for `vary`. Literal numeric enums stay discrete. Enforce this rule at runtime too.

`<Handle />` resolves relative scope IDs (`./`, `../`), inherits enclosing `<g transform>` matrices so `at` and
`DragEvent.ptr` stay in local coordinates, and fails `Validate` on duplicate handle IDs:

- **`vary` mode:** Names 1 or 2 distinct numeric `Param` keys without inverse math. Moyo solves drags via bounded,
  warm-started damped Gauss-Newton over forward evaluation, using continuous trials with final rounding for `int` and
  `step` parameters.
- **`solve` mode:** Receives frozen drag `start` (`ptr` and `params`) plus `delta` to compute multi-parameter
  constraints or locked ratios.
- **Safety and thin clients:** `solveHandle` lives in `matrix` alongside `<Handle />`. Moyo validates runtime patches
  and clamps interactive results to `min`, `max`, `step`, and `int`. On singular transforms, non-finite results, or
  non-convergence, it keeps the last valid state. Thin clients call `solveHandle(target, id, pointMm, start)`. The
  target includes the source identity and revision. Send the same `start: { ptrMm, params }` on each request. The host
  freezes the initial local-to-document transform and maps both pointers through its inverse. Local `delta` equals
  current minus initial pointer. The host retains solver functions. Ignore stale responses and cancel the gesture on
  revision change or missing Handle. Preview updates share the starting revision until commit.

## FeedbackPacket

`FeedbackPacket` is the transport-agnostic payload emitted by `iris` workbenches, tablet inputs, and live file watchers
(`Derender`). Blank `Draft` packets are valid without an active `Drawing`:

| Field                           | Surface source                              | Contents                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `target` / `canvas` / `variant` | Active scope                                | Source identity, sheet dimensions and active unit, optional effective Variant with Provenance                                                                                                                                                                                                                                                                                        |
| `draft`                         | Single `Draft`                              | Smoothed freehand strokes (semantic inks `guide`, `angle`, `fill`, optional `pressure` and `tiltDeg`), grid-snapped seed shapes, and `underlay` calibration (`translateMm`, `scale`, `rotationDeg`, point pairs, or 4-corner homography, `dpiHint`, `multiply`, `cleanScan`)                                                                                                         |
| `review`                        | Single `Review`                             | Freehand marks, rectified `Proof` captures, or imported vector strokes (`.rm`), box regions with `SceneSnapshot` hits, stateful `open` or `resolved` pins (`stableKey`, `bboxMm`, `source`), `Name #id` suggestions, `<use>` candidate disambiguation context, and draft or confirmed data-only spatial constraint intents (`perpendicularPitch`, `equalSpacing`, `minInkClearance`) |
| `measurements`                  | Any tool                                    | Explicit caliper segments (`fromMm`, `toMm`, `distanceMm`, `angleDeg`, optional `basis: "centerline"                                                                                                                                                                                                                                                                                 | "ink"`, `kind: "segment" | "pitch"`, and linked `checkProposal`) attached to the prompt |
| `matrixScope`                   | Matrix cockpit (`Pick`, `+Vary`, `+Rule`)   | Selected `scopeVariants[]`, proposed `Axis` sweeps, and `Rule` text changes with word diffs                                                                                                                                                                                                                                                                                          |
| `diffIntent`                    | Diff cockpit (`Pick Δ`, `Region`, `Decide`) | `a` and `b` target identities, picked `stableKey` `keys[]`, `regions[]` (`side`, `xMm`, `yMm`, `wMm`, `hMm` in trim-relative document millimeters), and `intent` (`style-only`, `revert-delta`, `keep-a`, `accept-b`)                                                                                                                                                                |
| `locks`                         | Matrix / Diff / Single                      | Active `Lock` entries (`<stableKey>`, `<variantId>`, or `<variantId><stableKey>`, such as `#frame`, `front`, or `front#cut_outline`)                                                                                                                                                                                                                                                 |
| `liveAttention`                 | Live pointer and selection                  | Latest `LiveAttention` snapshot (`surface`, `cursorMm`, `penHoverMm`, `hoveredStableKey`, active selections, open `questionPin` reply context, and optional `deskStream`)                                                                                                                                                                                                            |
| `directives`                    | Prompt & attachments                        | User directives, voice transcripts, and pinned `Param`, scene, `Finding`, `Variant`, or presentation-frame items                                                                                                                                                                                                                                                                     |

Feedback carries `surface` and `revision`. Use `target` for the active source identity (`{ drawing }`,
`{ matrix, variantId }`, `{ matrix }`, or `{ svg }`), `canvas` for sheet dimensions, and `variant` for optional full
effective inputs and Provenance. In a Diff, bind each `diffIntent` pick or region to side `A` or `B` even when both
sides share a `stableKey`. Hosts keep the approved scope and baseline, so an agent packet cannot broaden scope. Keep pin
resolution (`open` or `resolved`) independent of `detached`. On lost or ambiguous correspondence retain the original
key, text, and any available box and source. Never infer a new target from a source line alone.

`underlay` is source-agnostic across scanned files, clipboard images, overhead camera frames, public URLs, and local
watch folders. Client ingestion stays outside Moyo core protocol dependencies. Local bridges pass file references
instead of inline image blobs, and offline packets mark unavailable image references explicitly.

## Agent visual overlay (`OverlayPacket`)

Communication across the canvas is bi-directional. Moyo defines `OverlayPacket` so agents emit ephemeral `Overlay`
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
stale updates. A ghost proposes a single-cell Variant patch, an ordered list of Matrix cell IDs and patches for one
Matrix revision, or a saved Check patch. Reject duplicate or unknown cell IDs and conflicting single-cell and batch
forms. On explicit Apply, recompute the combined result under the current Locks, Checks, and anti-relaxation provenance
rules. If a single required Lock fails on a batch Apply, commit none of the cells. For a repair, require the original
Finding to improve or clear. For a design alternative without a Finding, require the other three safety conditions.
Apply never edits source. Hosts expose `iris.overlay` operations to push, update, toggle, or clear an entry by ID.

## Live attention stream (`LiveAttention`)

When a voice or computer-use agent assists the user live, companion workbenches (such as `iris`) stream compact deictic
context (`LiveAttention`) without screenshots. Updates scope to the active `surface`, `revision`, and target:

- Active surface (`single`, `matrix`, `diff`, or `pinboard`) and active `Drawing`, `Matrix`, or external `.svg` target
- Live `cursorMm`, decoupled `penHoverMm`, `hoveredStableKey`, and any active `<use>` candidate cycle index and hits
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
  "schemaVersion": "moyo.feedback/1",
  "surface": "single",
  "revision": "r1",
  "canvas": { "unit": "mm", "widthMm": 210, "heightMm": 297 },
  "draft": {
    "strokes": [
      {
        "intent": "guide",
        "points": [
          { "xMm": 10, "yMm": 20, "pressure": 0.4 },
          { "xMm": 30, "yMm": 20 }
        ]
      }
    ],
    "underlay": { "available": false, "translateMm": [10, 20], "scale": 0.1, "rotationDeg": 0 }
  }
}
```

```json
{
  "schemaVersion": "moyo.feedback/1",
  "surface": "single",
  "revision": "r2",
  "target": { "matrix": "laser-box.matrix.tsx", "variantId": "front" },
  "matrixScope": { "scopeVariants": ["front"] },
  "locks": ["front#cut_outline"],
  "review": { "pins": [{ "stableKey": "#old", "status": "open", "detached": true, "text": "Keep this gap." }] }
}
```

```json
{
  "schemaVersion": "moyo.feedback/1",
  "surface": "diff",
  "revision": "r3",
  "diffIntent": {
    "a": { "matrix": "laser-box.matrix.tsx", "variantId": "front" },
    "b": { "matrix": "laser-box.matrix.tsx", "variantId": "left" },
    "intent": "keep-a",
    "keys": ["#cut_outline"],
    "regions": [{ "side": "A", "xMm": 10, "yMm": 8, "wMm": 15, "hMm": 12 }]
  }
}
```

```json
{
  "schemaVersion": "moyo.overlay/1",
  "id": "o1",
  "surface": "single",
  "revision": "r4",
  "target": { "drawing": "copperplate.tsx" },
  "primitives": [
    { "kind": "ghost", "id": "A", "patch": { "params": { "slant": 60 } } },
    {
      "kind": "questionPin",
      "id": "q1",
      "atMm": [20, 15],
      "text": "Use the steeper slant?",
      "options": ["Show A", "Keep 55 deg"]
    }
  ]
}
```

```json
{
  "schemaVersion": "moyo.attention/1",
  "surface": "single",
  "revision": "r4",
  "target": { "drawing": "copperplate.tsx" },
  "cursorMm": [20, 15],
  "reply": { "overlayId": "o1", "questionId": "q1", "text": "Show A" }
}
```

A reply supplies context only. Apply requires a separate user action on the current candidate.

## CLI and MCP surface

Moyo exposes five commands. Commands write files only when `--output` is given, and print JSON or `--jsonl` on stdout.
Moyo also defines 1:1 MCP tool schemas (with an optional stateless stdio adapter) and keeps HTTP server and interactive
bridge hosting outside `moyo` in companion `iris`:

1. **`render INPUT`:** Render a `Drawing`, `Matrix`, or `--variant` target to SVG, PNG, or PDF (`--format svg|png|pdf`,
   inferred from `--output` suffix, default `svg`, with `--matrix`, `--proof`, or Phase 2 `--crop` options). When
   `--output` is omitted for SVG, JSON stdout includes inline `svg` alongside `Provenance`. When `--output` is a
   directory on a Matrix, preflight all destinations before writing. Encode each ID as a single portable filename
   component and append the format extension. Reject collisions under the destination filesystem rules, reserved names,
   and paths outside the chosen directory. Report each successful file and each failure in cell order. Keep successful
   files and return failure for a partial batch. Binary formats require `--output`.
2. **`inspect INPUT [QUERY]`:** Route the `matrix` section directly to `matrix` for [axis metadata](matrix.md#axes)
   without calling `inspectScene`. Use `inspectScene` for queries on a rendered Drawing or external `.svg` input. The
   grammar accepts a `section` (`brief`, `anchors`, `nodes`, `meta`, `matrix`, `inventory`), a `selector` (`#frame`,
   `#*_rib`, `#slant-row-*`, `.angle`, or literal external IDs such as `#ZIGZ.DOWN`), or a predicate `call` (`distance`,
   `pitch`, `contains`, `overlaps`, `aligned`, `spacing`, `clearance`, plus optional `basis` token). Phase 2 adds
   `sensitivity()` and `sweep(...)`. Empty matches return an empty array in JSON.
3. **`verify INPUT`:** Check `Provenance` hashes, run `--policy print|plotter|laser|file.ts` (`analytic` plus
   `needs-dom`), enforce `--lock` regressions, and compute `--autofix` patches for `safe: true` suggestions. Basic
   `--matrix` verification ships in Phase 1 (axis-clustered summaries stay in Phase 2). `verify --autofix` computes safe
   fixes in memory and prints the report plus patched `Variant` JSON on stdout. When `--output` is given, it writes the
   file. It never mutates `.tsx` source files in place.
4. **`diff INPUT_A [INPUT_B]`:** Emit `SemanticDiff` JSON across four modes: two variant targets (`variant`),
   `--baseline <ref|file>` (`baseline`), `--sequence` (`sequence`), or an external `.svg` file (`inkscape`).
5. **`derender FILE.svg`:** Convert raw, Inkscape, or Adobe Illustrator SVG into formatted `.tsx` (`--target '#id'` for
   scoped extraction, unused auto-IDs stripped by default, `--keep-ids` to retain raw IDs). When `--output` is omitted,
   JSON stdout includes the generated `tsx` string.

### Command inputs and results

For render, inspect, and verify, use `INPUT` for a Drawing, Matrix, or Variant file. Use an external `.svg` file
directly as `INPUT` for `inspect`, `verify`, and `diff` in `reopened-svg` mode. With a Matrix input, `--variant ID`
selects one cell. With no positional input, `--variant FILE.json` loads a saved Variant. Never infer a cell from a file
suffix. Use `--matrix` for the whole set. Reject a simultaneous cell selection. A Matrix render requires an explicit
selection or `--matrix`. Use `inspect INPUT matrix` for the gallery. For batch output, `--output` must name a directory.
With `diff CURRENT --baseline REF`, REF is A and CURRENT is B. With two inputs, use positional order. Use two saved
Variant files to compare individual cells. `diff MATRIX --sequence` emits adjacent pairs in expansion order.

Allow `--set k=v` and `--profile` on render, inspect, and verify. Decode according to the Param schema, including JSON
for custom paper objects. Reject duplicate keys. A CLI override wins over saved or generated values. With
`render --proof`, apply `--profile` only to the review appearance and return the
[Proof registration record](drawing.md#proof-registration) for each sheet, including when writing an artifact.

Reserve `--policy` and `--autofix` for verify. A repeated `--lock` consumes one target each time on verify or diff.
Reject irrelevant flags and conflicting output formats. With `--output`, write the artifact, generated source, patched
Variant, or otherwise the JSON report. Refuse a single patched Variant output for a multi-cell repair. Never overwrite
source inputs.

For selectors, treat a dot after `#` literally. A leading dot selects a class. An asterisk matches zero or more
characters within one ID. Accept exact occurrence paths, including `/svg/path[0]`. Predicate arguments are
comma-separated selectors, finite numeric literals, or the axis and box tokens above. Reject nested calls. For example,
`moyo inspect sheet.tsx 'clearance(#frame,trim)'` and MCP tool `inspect` with
`{"input":"sheet.tsx","query":"clearance(#frame,trim)"}` return the same signed gaps in millimeters. Quote shell queries
that contain globs or brackets. For example, `moyo inspect sheet.tsx '#Squares/path[0]'` maps to
`{"input":"sheet.tsx","query":"#Squares/path[0]"}`.

Each tool takes the corresponding verb name. The following examples show the MCP arguments, required result content, and
representative diagnostic codes. The CLI uses the same inputs and results.

| Tool       | Arguments                                      | Success             | Example error                                         |
| ---------- | ---------------------------------------------- | ------------------- | ----------------------------------------------------- |
| `render`   | `{"input":"copperplate.tsx"}`                  | `svg`, `provenance` | `backend-unavailable` for a requested missing encoder |
| `inspect`  | `{"input":"sheet.tsx","query":"inventory"}`    | Physical inventory  | `invalid-input` for a malformed query                 |
| `verify`   | `{"input":"sheet.tsx","policy":"print"}`       | Checks and Findings | `needs-dom` for an unresolved required bound          |
| `diff`     | `{"input":"sheet.tsx","baseline":"prior.svg"}` | SemanticDiff        | `missing-baseline` for an absent reference            |
| `derender` | `{"input":"classic.svg","target":"#ZIGZ"}`     | `tsx`               | `invalid-input` for a missing selection               |

Return diagnostics as `{ code, detail }` with optional target and source location. Report tool errors in the structured
result even without an artifact.

Use JSON on stdout. JSON Lines emits one result per input or cell in sequence order, followed by
`{"type":"summary","succeeded":1,"failed":0,"exitCode":0}` for a single success. Send human diagnostics to stderr. MCP
returns the same structured results and diagnostic codes. Use the first applicable exit status in this table.

| Exit | Outcome                                                             |
| ---- | ------------------------------------------------------------------- |
| 2    | Invalid input, missing baseline, or replay mismatch                 |
| 6    | Unavailable backend or output error                                 |
| 5    | Lock violation                                                      |
| 4    | Policy failure                                                      |
| 3    | Incomplete verification, including required unresolved measurements |
| 0    | Success                                                             |

Browser-only enrichment runs in Playwright or Iris. An inspection can report unknown bounds successfully. Verification
cannot certify a required unknown measurement.

### CLI runtime and distribution

Source imports such as `./parallel-pen.js` refer to the emitted module. In a source workspace, resolve an absent
relative `.js` entry to its unique `.ts` or `.tsx` source. Reject ambiguous candidates across loaders.

Headless modules use standard ESM TypeScript. Browser adapters and CLI loaders own host-specific APIs.

- **Development and `npm` distribution (`Node 26+`):** Tests (`node --test`), linting (`oxfmt`, `oxlint`), and `npm`
  usage target Node 26+. They use `module.registerHooks` plus `oxc-transform` or `esbuild` for user `.tsx` loading and
  internal `"moyo"` package subpath resolution.
- **Standalone CLI binary (`bun build --compile`):** Zero-dependency release binaries compile via Bun
  (`--no-compile-autoload-dotenv --no-compile-autoload-bunfig`). A thin `Bun.plugin` hook resolves `"moyo"`,
  `"moyo/jsx-runtime"`, `"moyo/jsx-dev-runtime"`, and the canonical `moyo/*` subpaths inside user `.tsx` files without
  `node_modules`. Release automation runs an isolated `./moyo render` smoke test outside any `node_modules` directory.
