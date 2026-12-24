---
state: active
created: 2026-12-16
updated: 2026-12-24
---

# Dictionary

This dictionary defines the canonical domain terms for `sumi`, a 2D vector drawing engine, variation system, and client
protocol. Use each term with one meaning across code, CLI flags, schemas, and companion tools.

## Terms

**Axis** A variation dimension in a `Matrix`. The `axis` function pairs selected values with candidate hints. An
`ExpandedAxis` reports the origin (`values` or `computed`) and the remaining candidates, if any. _Avoid_: Dimension,
param axis

**Bézier** A polynomial curve with two endpoints. A quadratic Bézier has one control point and a cubic Bézier has two.

**Canvas** An immutable 2D sheet definition that combines `Paper`, `Margin`, `bleed`, `origin`, and `unit`. It exposes
positioned `inner`, `trim`, and `bleed` boxes.

**Check** A constraint on geometry, style, or layout that emits a `Finding` for one Scene or an entire Matrix. _Avoid_:
Validation rule, lint rule

**Component** A pure TSX function that converts typed inputs into a `VNode` subtree, such as `SVG`, `Layer`, `Repeat`,
`Tile`, `Hatch`, or `Path`. _Avoid_: Mixture, widget

**Derender** Safe, `eval`-free ingestion of external SVG files (such as Inkscape or Adobe Illustrator documents) into
`VNode` trees or formatted `.tsx` source.

**Dialect** A specialized `Extension` that adds XML namespaces, permitted element or attribute grammar, and optional
root metadata (such as `inkscape` or `rdf`) to pure W3C SVG.

**doc** Author-provided text that explains design intent, terminology or editing constraints for a file, group or
element. The SVG source spelling is `_:doc`.

**Drawing** The default entry of a drawing file, either a static SVG document or a parametric definition that produces
one. Authors can share named Components and helpers in the same file. _Avoid_: Template, sheet

**Extension** A stateless document pipeline hook passed explicitly to `core` (such as a post-normalize transform, lint
pass, or XML `Dialect`) with zero global registry. _Avoid_: Mixture, plugin

**FeedbackPacket** A transport-agnostic payload that carries user directives, `Draft` or `Review` annotations,
measurements, `Matrix` or `Diff` selections, `Lock` updates, and `LiveAttention` context.

**Finding** A structured result from a `Check`. It contains a status (`pass`, `warn`, `fail`, `needs-dom`), measured
values, targets, and optional `suggest` patches.

**Handle** A declarative `<Handle />` meta-node (`vary` or `solve`) inside a parametric `Drawing`. It maps canvas
pointer drags to constrained `Param` updates and stays out of exported SVG.

**LiveAttention** Compact deictic telemetry (`surface`, pointer and hover coordinates, hovered `stableKey`, active
selections, and optional `deskStream` updates) streamed from a companion workbench without screenshots.

**Lock** A regression guard on an element (`stableKey`), a `Variant` (`variantId`), or a scoped element (`variantId`
plus `stableKey`, such as `front#cut_outline`) that fails on unintended drift. _Avoid_: Freeze, frozen key

**Matrix** A default module entry that produces Variants from drawings or render functions through `cartesian`,
`collection`, or `assembly` expansion. _Avoid_: Spec, catalog, series

**Overlay** An ephemeral agent-to-human visual layer (`OverlayPacket`) drawn in trim-relative document millimeters
(`callout`, `dimension`, `construction`, `ghost`, `questionPin`) that stays out of exported SVG.

**Param** A typed structural or geometric input (`Params` in prose, `params` in code) declared by a parametric `Drawing`
or `Matrix`. It can alter coordinates and `geometryHash`. _Avoid_: Prop, option, knob

**Path location** A position on one edge of a particular path value. Its edge and parameter identify the branch at a
crossing.

**Path node** An on-curve endpoint in an editable path. A node can have incoming and outgoing Bézier controls. A
[Handle](doc/spec/protocol.md#handle-interaction) binds a gesture to Params.

**Policy** A composable set of `Check` definitions, such as `builtin.print`, `builtin.plotter`, or `builtin.laser`,
composable with `.extend(...)` and evaluated on one `Scene` or a `Matrix`.

**Prelude** The set of authoring names that a Sumi loader imports into a TypeScript module when the author uses them
without a local binding. The package exports the list as `prelude` and the matching types through
`@elifba/sumi/prelude`. The [math](doc/spec/drawing.md#math) namespace `M` operates on numbers. The
[geometry](doc/spec/drawing.md#two-dimensional-geometry) namespace `G` operates on points, vectors and shapes.

**Profile** A named `Style` preset, such as `outlined`, `filled`, or `dark`, that changes visual appearance without
changing `geometryHash`. _Avoid_: Skin, theme

**Proof** A printable `Drawing` or `Variant` output (`render --proof`) stamped with four corner fiducials and a compact
`Provenance` tag for physical review or real-pen testing. _Avoid_: Proof sheet, test printout

**Provenance** A record of the source, engine version, full geometry and Style digests, and available input fingerprints
for one render of a Drawing or Matrix cell.

**Rule** Authored customization logic inside a `Matrix` that adapts `params`, `Profile`, or `Style` for matching
`Variant` subsets with human-readable `intent` text. _Avoid_: Check, policy rule

**Scene** The inspection model for one render. It tracks occurrences, measurements, and unresolved bounds.

**SceneSnapshot** The serializable state of a Scene, with optional DOM measurements. A full-precision SceneSnapshot and
the corresponding Provenance together form a Lock baseline.

**SemanticDiff** A structured comparison between two rendered outputs keyed by `stableKey` and dual hashes
(`geometryHash`, `styleHash`). It emits a top-level `verdict` and element delta groups.

**Style** An appearance-only layer (fill, stroke, non-geometric stroke width, dash pattern, opacity, and visibility)
that can alter `styleHash` without altering `geometryHash`. _Avoid_: Paint, skin

**SVGX** A Sumi source module with the `.svgx` extension. It uses TSX with the Prelude and can end in a Drawing
expression. The `svgx` executable writes the resulting SVG.

**Variant** One render of a Drawing or Matrix cell with its effective Params, Profile, Style overrides, serialization
precision, and Provenance for replay. _Avoid_: Recipe, preset, item
