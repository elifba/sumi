---
state: active
created: 2026-12-16
updated: 2026-12-24
---

# Matrix specification

This document specifies parameterized `Drawing` authoring, `Params` versus `Style` hashes, portable `Variant` files,
`Matrix` expansion models, `Axis` semantics, and `Rule` definitions. Client protocols, inspection, and `SemanticDiff`
live in the [Protocol specification](protocol.md). See [callable Drawings](authoring.md#one-svg-root),
[editable inputs](authoring.md#editable-inputs), and [named Style](authoring.md#named-style).

- [Ownership and boundaries](#ownership-and-boundaries)
- [Parametric Drawing contract](#parametric-drawing-contract)
- [Variant and Provenance](#variant-and-provenance)
- [Replay](#replay)
- [Input fingerprints](#input-fingerprints)
- [Canonical hashes](#canonical-hashes)
- [Matrix expansion models](#matrix-expansion-models)
- [Axes](#axes)
- [Rules and exclusions](#rules-and-exclusions)
- [Authoring API](#authoring-api)

## Ownership and boundaries

1. **One `Drawing` spectrum:** Static `<SVG />` files and parameterized `SVG(...)` modules share the same `Drawing`
   concept. Adding one parameter to a static file requires zero vocabulary shift.
2. **Domain logic stays outside the engine:** Publication structures like chapters, books, product codes, and
   promotional wrappers belong in consumer projects like `kata`, never inside `sumi`.
3. **One format for variation and replay:** Every cell inside a `Matrix` and every standalone exported configuration is
   a `Variant`.

## Parametric Drawing contract

A loadable `Drawing` or `Matrix` file exports one default entry, while authors share ordinary named components and
helpers. A parametric `Drawing` declares typed `params`, optional `style` defaults, named `profiles`, optional
drawing-local `checks`, and a pure body that returns the root children. Iris reads these schemas to build its controls.

`matrix` owns the parametric definition, Param builders, `Profile`, `<Handle />` with `solveHandle`, `matrix(...)`,
`Axis`, `Rule`, `exclude`, and `Variant` (strict decoding of `sumi.variant/1` via `core`'s shared `codec` plus
single-pass replay).

`matrix` defines the structural types for `Check`, `Finding`, and `Policy` and retains the declarations. The
[Check scope](protocol.md#policy-check-and-finding) determines the callback input. Drawing-local Checks receive inferred
`{ params, scene, style }` values for one render. A whole-set Check receives all cells in expansion order. Authored
assemblies can import built-in Policies such as `policy.laser` from `@elifba/sumi/audit`. The `audit` module imports the
declaration types from `matrix` and owns the built-in Policies, `.extend(...)`, execution, and suggestion validation.

`scene` computes both hashes so static `<SVG />` drawings can obtain them without importing `matrix`. The role of each
value determines whether it belongs in `Params` or `Style`.

- **Coordinates use `Params` (`geometryHash`):** Values that enter coordinate math belong in `Params` (such as `cols`,
  `rows`, `unit`, `slant`, `material` kerf offsets, or `frameWidth` in `inset(grid.box, frameWidth / 2)`). When a
  `Param` controls geometric inset math, `Style` overrides cannot alter that element's stroke weight.
- **Appearance uses `Style` or `Profile` (`styleHash`).** Editable overrides include `stroke`, `fill`, `dash`,
  `opacity`, `visible`, and non-geometric stroke weights. The [authored rules](drawing.md#typed-style-and-hoisting) also
  accept typography and layout declarations. Keep those declarations in the source. Font metrics and text positioning
  contribute to geometry.

Companion tools apply `Profile` switches (`outlined` versus `filled`) and local `Style` overrides with zero re-layout
and zero change to `geometryHash`. Because a `Profile` can change visible ink bounds or hide guides, `scene` and `audit`
reuse cached geometry and refresh affected print checks and inventory.

## Variant and Provenance

`sumi.variant/1` carries `params`, `profile`, named `style`, and selector `rules` together. It appends the normalized
`style` map to the input fingerprint tuple only when the map has entries.

A Variant captures one render. Exactly one source shape occurs at the top level and repeats unchanged in `provenance`. A
standalone source uses `{ drawing }`. A cell uses `{ matrix, variantId }`, including cells with anonymous render
functions. Reject conflicting or mismatched identities. Store all effective `params`, the selected `profile` (a name or
`null`), named Style edits in `style`, selector overrides in `rules`, and serialization `precision`. Keep the Profile's
own rules out of `rules` so a Profile switch can replace them. In this example `inputsSha256` covers the values shown
below. The source and output digests are illustrative.

```json
{
  "schemaVersion": "sumi.variant/1",
  "drawing": "copperplate.tsx",
  "precision": 4,
  "params": { "cols": 15, "rows": 10, "slant": 55, "step": 5, "unit": 6, "frameWidth": 0.6 },
  "profile": "outlined",
  "style": { ".minor": { "strokeWidth": 0.16, "opacity": 0.6 }, ".frame": { "stroke": "#1e40af" } },
  "provenance": {
    "drawing": "copperplate.tsx",
    "sourceSha256": "8a48ea9f5ceb1b6bb2596568b48c3f6c55ed7c6de2b169b44d19bb696ae079b3",
    "inputsSha256": "e2f93c0bd5e325ea1e55af1101c72b8c73f3b4761e63db7bce2681384f490f05",
    "geometryHash": "f5aa22ca91d0e841c3b7a4f2d1980c4e5b73a2f16c8d9401a3f28e7b11c059ab",
    "styleHash": "ff79292f4a83b120e7c4d95210a63b8f24d1e7c9580ab31f7c2e41d90b3872cd",
    "sumiVersion": "0.1.0"
  }
}
```

Static drawings use `params: {}` and `profile: null`. For a parametric Drawing, use `profile: null` until a Profile is
selected. Do not select the first declared Profile implicitly. Resolve source paths relative to the Variant file.
Browser hosts supply an equivalent base and resolver. Hosts authorize code and resources before loading them. A Variant
carries data only. It cannot archive source, dependencies, or Paper methods.

Use `decodeVariant(value)` from `@elifba/sumi/matrix` or `@elifba/sumi/wire` to validate the record before loading the
source. Use `decodeProvenance(value)` from `@elifba/sumi/matrix` for a separate Provenance record. The decoders check
the recorded identity, precision, digest format, and data types where applicable. The source schema determines the
allowed Param names, ranges, choices, and Profiles during replay.

### Replay

1. Resolve the default entry. For a Matrix, identify the original cell after exclusion and before Rules.
2. Decode the saved effective inputs against the current schema. Skip Rule application. Recompute derived values and
   enforce the final [exclusion check](#rules-and-exclusions).
3. Render once at the saved precision. Compare both digests, the engine version, and each recorded fingerprint and cell
   index. Report missing cells, invalid inputs, unavailable evidence, order changes, and source, input, version or
   output drift separately. Equal output digests alone cannot establish that the source is unchanged.
4. Reuse that result for an unmodified replay. Only after successful replay, apply requested edits and produce new
   Provenance. Compare the original render with the saved digests, never the edited result.

### Input fingerprints

Use the [canonical JSON encoding](#canonical-hashes) and SHA-256 for both fingerprints. Encode the following values
directly, without the projection wrapper or SVG rounding.

- `sourceSha256` covers a list of `[path, digest]` pairs for the entry, its transitive local imports and the resources
  the host resolves for the render. Include each path once. Use the SHA-256 of each file's original bytes. Use POSIX
  paths relative to the entry directory and sort by path in UTF-16 code unit order. A host with virtual sources supplies
  equivalent logical paths and bytes. Exclude the output path and temporary checkout root.
- `inputsSha256` covers `[variantId, params, profile, style, precision]` with the effective serialized inputs and `null`
  for a standalone Drawing's absent cell ID. Keep full numeric precision. A Param edit smaller than the rounding
  increment can leave the output digests unchanged.

Record both fingerprints in the SceneSnapshot and its Provenance when available. For a Matrix cell also record the
zero-based `renderOrderIndex` in Provenance after exclusion. The index follows expansion order even when a host renders
cells in another order. If a host lacks the source bytes, omit the source fingerprint and report the gap. The
[CLI baseline](cli.md#inspect) requires both fingerprints for a non-null pair.

### Canonical hashes

Use SHA-256 over compact UTF-8 JSON without a BOM or final newline. Preserve whitespace inside strings. Encode each
projection as `[1, kind, precision, payload]` with `kind` equal to `"geometry"` or `"style"`. Recursively sort object
keys by UTF-16 code unit and emit key/value pairs in that order. Use ECMAScript `JSON.stringify` for individual strings
and finite numbers. Keep array order. Apply the [SVG numeric rules](drawing.md#tsx-runtime-and-vnode-tree) before
encoding. Store 64 lowercase hexadecimal characters. Only on-screen summaries can abbreviate these digests to the first
eight characters. [Proof registration](drawing.md#proof-registration) uses both full digests to compute a separate
lookup key. Compute the digests before adding the marks or a separate sheet for the Proof. The original Canvas
determines the geometry even when the caller selects a larger sheet with [`--paper`](cli.md#render).

- Geometry contains the Canvas unit, positioned boxes, viewBox, and ordered placement tree. Include element kind,
  geometry attributes, transforms, significant text, font metrics inputs, and resolved reference geometry. Keep hidden
  placements in this projection. Exclude identifiers, class names, and appearance. Resolve supported CSS geometry first.
  If either projection remains unresolved because of `needs-dom` or incomplete evidence, report incomplete evidence and
  withhold certification hashes.
- Style contains the ordered resolved appearance records for those occurrences, including visibility, inherited paint,
  and referenced paint servers. A class change matters only through its effects. A geometry edit can also change Style.
  Compare matching occurrences independently of the document digests.
- Both projections omit source locations, Handles, Overlays, Proof marks, comments, and descriptive RDF. A pure ID
  rename can change anchors without changing either digest. Preserve the anchor delta in the diff.

Compare artifact bytes separately. Pin sources, dependencies, resources, precision, engine, and extensions for exact SVG
replay. Host PNG and PDF tests compare dimensions, content, and rendered pixels with fixture-specific tolerances.

## Matrix expansion models

Probing multi-sheet workflows in `iris` yielded three canonical `Matrix` models, typed as a TypeScript union that
rejects conflicting `drawing`, `drawings`, and `render` fields:

| Kind         | Shape                                                            | Inference rule                                 | Concrete example                                                                                                    | Key requirement                                                                       |
| ------------ | ---------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `cartesian`  | Multi-axis outer product (`A × B × C`)                           | `axes` with one `render` function or `Drawing` | Parallel Pen (`4 × 3 × 2`, two exclusions), Plotter Sweep (`petals × twist`)                                        | Shared `geometryHash` detection across `Profile` presets (`outlined` versus `filled`) |
| `collection` | Named independent `drawings` with zero or optional shared `axes` | `drawings` map present without `kind`          | Book Figures (`4 diagrams × 3 profiles`), Brand & Labels (`favicon-16`, `badge-64`, `label-90x50`, `header-200x48`) | Shared profile tokens across figures and per-variant readability checks               |
| `assembly`   | Physically coupled parts sharing `params`                        | Explicit `kind: "assembly"`                    | Laser Box (`front`, `back`, `left`, `right`, `bottom`, `lid`)                                                       | Cross-part geometry constraints (`material` kerf fit between `slot` and `tab`)        |

A single `Matrix` engine normalizes inferred `kind` once and supports all three models without forcing assemblies or
collections into artificial grids.

Call `matrix(options).expand(limit)` to read `kind`, `limit`, `axes`, `rules`, `cells`, and the optional
`sharedSummary`. The default limit is 10,000 candidates before exclusion. Expansion computes identities and Rule targets
without calling the render functions. Each cell has a `variantId`, a zero-based `renderOrderIndex`, and the original
`row`. Use `cell.resolve()` to apply the matched Rules and `cell.render(selection)` to render the resulting selection.

**Cell identity.** A lone drawing or part key identifies a cell without selectable axes. Otherwise use
`encodeURIComponent(JSON.stringify([key, ...pairs]))`, where `key` is the drawing or part key or `null`. Each pair
contains the axis name and serialized value in declaration order. Canonicalize object keys as above. Compute this ID
after exclusion and before Rules. A custom `variantId(ctx)` reads the same original row. Reject empty or duplicate IDs
and IDs containing whitespace, `#`, or `/`. Iris display order has no effect.

## Axes

Use `param.discrete(mm(6), [3.8, 6])` for enumerated measurements. Each choice must satisfy the original field, all
choices must be distinct and the default must be present. Supply no step. A Handle snaps to the nearest choice and
retains the first choice on a tie. Use the field's `choices` as axis values to expand them. A collection infers only
candidates shared by every Drawing. Explicit candidates and selected values must be valid in each Drawing.

Parametric `SVG` takes an optional `exclude(values)` predicate on the serialized Params. Use it for combinations that
the Drawing cannot render. Return `true` to exclude with the default message, a nonempty string to supply the reason, or
`false` or `undefined` to keep the row. Sumi checks the standalone call, initial Matrix membership and final selection
after edits. Apply related edits together. Keep renderable layout errors in Checks. The Matrix exclusion still applies
to the complete derived row.

Use `expansion.matching({ paper: "a4" })` to filter original rows by serialized values. It returns all matches in render
order. The caller must handle zero and multiple matches. Use `expansion.explain(fields?)` to list excluded
`{ row, reason }` records that match the given fields without changing cell order or IDs. Use
`cell.effectiveRow(cell.resolve(edits))` for the final derived values of a draft. Keep the original `cell.row` and ID
for replay. Pass a resolved selection to `cell.render`.

A local `cell.resolve({ style: { ink: "navy" } }, saved)` merges validated named Style fields with saved ones, while
`rules` holds selector PaintRules overrides. The wire patch has its own closed schema.
`provenance(tree, selection, { variantId, sources })` computes the CLI input and rendering digests. Supply a complete
map of entry-relative slash paths to original byte SHA-256 digests. Omit `sources` when the graph is incomplete. A host
owns access and the identity of the selected export.

Each `Axis` represents one grouping or slice dimension of a `Matrix` (`nib`, `paper`, `profile`, `part`, `drawing`). Use
`axis(values, { candidates })` to create an `Axis<T>` with explicit candidate hints. For example,
`axis([4, 8], { candidates: [4, 6, 8] })` selects 4 and 8. After expansion, `matrix.expand().axes` contains
`ExpandedAxis` records. This example has `origin: "values"` and only 6 remains a candidate. Through
`inspect INPUT matrix`, `sumi` exposes axis origin metadata so interactive clients and agents know how to handle each
axis:

- **`values` axis:** Backed by discrete enumerated choices (`nib: [3.0, 3.8, 4.5, 6.0]`, `paper: ["a4", "a5"]`).
  Optional unapplied candidates come from the underlying `Drawing` `Param` schema or explicit
  `axis(values, { candidates })` hints.
- **`computed` axis:** Derived structurally from public `derive` expressions or `drawings` keys (`part` by default for
  `assembly`, `drawing` by default for `collection`). Private `derive` intermediates (such as internal file paths or
  lookup records) stay out of exported `computed` axes. Interactive tools filter by `computed` values instead of adding
  or removing them.

UI layout concepts such as table row, column, or slice hints stay outside `sumi` in companion tools (`iris`). Companion
tools read default axis priority from declaration order in `axes`. A `Matrix` can also expose high-level `sharedSummary`
constants (such as `"Joinery finger tab 12 mm"`) for Matrix inspection.

**Important distinction:** Not every `Param` becomes an `Axis`, and non-`Param` concepts like `Profile` or `part` can
act as axes.

## Rules and exclusions

A `Matrix` supports two transformation hooks alongside pure expansion:

- **`Rule`:** Authoring logic declared via `rule(id, { title?, intent, when?, apply })` that adapts `params`, `profile`,
  or `style` for matching subsets. `apply` returns `{ params?, profile?, style? }`. Use `rules: (rule) => [...]` to
  infer callback types from the Drawing. A list of previously defined Rules is also valid.
- **`exclude`:** One predicate or an array of predicates that prune invalid combinations before rendering (inspired by
  `kata` `Variants.exclude`). Return `true` or a nonempty reason string to exclude a row. Return `false` or `undefined`
  to keep it.

Expansion uses serialized values. The readonly row contains the selected drawing or part key, Param values, Profile
name, and public computed axes. Reserve `profile`, `drawing`, and `part` for those roles. Reject ambiguous names. Type
the callbacks from the Param builders and literal axis choices.

1. Start from Drawing defaults and shared Matrix defaults. Expand drawing keys first, then selectable axes in
   declaration order, last axis fastest. Preserve each list's order for `sequence`. Reject empty lists and products
   above the host's reported cell limit before allocation. An absent axis list yields one row per drawing.
2. Apply the axis values. One pure `derive(row)` returns public computed fields. Keep private intermediates local.
3. Drop rows that match any `exclude` predicate. Reject total exclusion. Assign and validate the remaining IDs.
4. Match every `when` against the original derived row. An object matches all its fields by serialized value. A missing
   `when` matches all rows. Expose matches as `targets: variantId[]` per Rule.
5. Run matched `apply` callbacks in order against the current row. Later patches replace individual Params or the
   Profile name and merge Style by selector and property. Apply explicit cell overrides next and CLI overrides last.
   Reserve `--profile` for the review appearance when [rendering a Proof](drawing.md#proof-registration). Recompute
   derived fields after each change. Keep the original ID and matches. On [replay](#replay), substitute the saved
   effective values for the Rule results. Reject any final row that violates an exclusion, including after edits.
6. Hydrate the render inputs, render each cell, and compute Provenance. Then `audit` evaluates local Checks, per-cell
   Policy, and whole-set Checks. A standalone replay cannot certify a whole-set Check without its peers.

All external inputs decode from `unknown` through one runtime schema that rejects unknown keys, non-finite numbers,
invalid choices, and out-of-range authored or `Rule` results. Value clamping applies strictly to interactive
`<Handle />` gestures. Cross-variant deduplication tracks `geometryHash` matches across generated `Variant` outputs to
surface shared layouts automatically.

## Recover equal spacing

Use `recoverSpacing({ scene, selector }, axis)` from `@elifba/sumi/matrix` on a measured SVG selection. For a calibrated
raster, pass `{ spanPx, spanMm, centersPx }` instead. The host supplies the physical span of the image and the selected
pixel positions along the same axis (`"x"` or `"y"`), measured from the trim origin. Select 3 to 10,000 distinct centers
within the sheet. Sumi sorts the centers and reports each SVG `stableKey` or raster `index`, `center` and signed
`residual` relative to the equal intervals between the first and last centers.

Ask the author which constraint to preserve. Call `fixedCount(selector, tolerance)` or `fixedPitch(selector, tolerance)`
with the selector in the proposed Drawing. Each method requires all residuals to fit the tolerance (default 0.01 mm).
The result supplies `params`, `centers(values)` and drawing-local `checks`. The Params are `span` in millimeters and
either an integer `count` or a `pitch` in millimeters. The Check compares the actual span, mark count and centers
against the chosen layout. Keep both end margins. Reject a layout if it cannot fit 2 to 10,000 marks within tolerance.

On a 100 mm sheet, centers at 10, 30, 50, 70 and 90 mm fit either rule. At 140 mm, fixed count gives five marks at 30 mm
intervals. Fixed pitch gives seven at 20 mm intervals. The host previews the chosen Drawing separately and controls
source authorization and acceptance. Recovery reads geometry only and leaves the input intact.

## Authoring API

Use [`SVG(options, body)`](authoring.md#one-svg-root) and the [input builders](authoring.md#editable-inputs). In JSON,
`paper("a4", "a5")` serializes as a preset name string or a `{ width, height, unit, name }` object. Preset names match
exactly. Compare custom papers by all four fields. A custom paper remains distinct from a preset with the same size.
Hydrate Paper before evaluating the body.

Numeric builders accept a default, an optional inclusive range, and an optional positive drag step. For example,
`mm(2, [1, 5], 0.25)` lets a [Handle](protocol.md#handle-interaction) select values from 1 through 5 in increments of
0.25. Count steps from the lower bound or from zero if the range is absent. For `int`, use an integer step and start at
the first integer in the range. The step guides interactive edits and `inspect` sensitivity trials. It does not restrict
authored values.

Use `bool(false)` for a boolean and `choice("left", "right")` for a string choice. Each choice list must contain the
default and have distinct entries. The body receives the inferred string union, boolean, and live `Paper` values. Pass
serialized values to `drawing(overrides)`. Call `resolveParams(drawing.params, overrides)` to validate external input
and obtain the complete serialized values with defaults. For example, `Paper.a6` gives `"a6"`, while
`Paper({ width: 105, height: 148, name: "a6" })` gives `{ width: 105, height: 148, unit: "mm", name: "a6" }`.

The [Prelude](drawing.md#prelude) supplies common builders and Components. The excerpts assume explicit imports for
other names, including custom Components and Checks. Example module paths such as `copperplate.tsx`,
`parallel-pen.matrix.ts`, and `laser-box.matrix.tsx` represent consumer paths outside Sumi's own source tree.

In Copperplate, `unit` determines both the sheet dimensions and the grid pitch. The thickness of the frame also
determines its inset. Use a typed stroke binding to protect that relationship.

```tsx
export default SVG(
  {
    params: { cols: int(15), rows: int(10), unit: mm(6), frameWidth: mm(0.6) },
    size: (p) => [p.cols * p.unit, p.rows * p.unit],
    style: { ink: color("blue") },
  },
  (p, s, { canvas, stroke }) => (
    <rect {...inset(canvas.inner, p.frameWidth / 2)} fill="none" stroke={s.ink} stroke-width={stroke.frameWidth} />
  ),
)
```

Use a parametric Drawing as a Matrix source. In the following example `ParallelPen` declares `nib`, `paper`, `slant`,
and `slantStep`, with `outlined` and `filled` Profiles.

```ts
// parallel-pen.matrix.ts
import ParallelPen from "./parallel-pen.js"
export default matrix({
  drawing: ParallelPen,
  axes: { nib: [3.0, 3.8, 4.5, 6.0], paper: ["a4", "a5", "a6"], profile: ["outlined", "filled"] },
  rules: (rule) => [
    rule("thin-nib-clearance", {
      title: "Thin nibs",
      intent: "Lift slant spacing to 2.2x nib at 80 deg for 3.8 mm and thinner nibs.",
      when: ({ nib }) => nib <= 3.8,
      apply: ({ nib }) => ({ params: { slantStep: nib * 2.2, slant: 80 } }),
    }),
  ],
  exclude: ({ nib, paper }) => nib === 6.0 && paper === "a6",
})
```

```ts
// book-figures.matrix.ts (collection over independent drawings and profiles)
export default matrix({
  drawings: { fig1: FigureOne, fig2: FigureTwo },
  axes: { profile: ["light", "dark"] },
})
```

```tsx
// laser-box.matrix.tsx (coupled assembly sharing params and cross-part policy)
export default matrix({
  kind: "assembly",
  params: { width: mm(120, [60, 240]), kerf: mm(0.15, [0.05, 0.3]) },
  drawings: {
    front: (v) => <BoxPanel side="front" {...v} />,
    left: (v) => <BoxPanel side="left" {...v} />,
  },
  policy: policy.laser.extend({ add: [slotTabKerfCheck] }),
})
```
