---
state: active
created: 2026-12-16
updated: 2026-12-26
---

# Dictionary

This dictionary defines the canonical domain terms for `sumi`, a 2D vector drawing engine, variation system, and client
protocol. Use each term with one meaning across code, CLI flags, schemas, and companion tools.

For companion workbench concepts (`Work`, `Source`, `Entry`, `Surface`, `Cockpit`, `Underlay`, `Pinboard`), see the
[Iris dictionary](../iris/.local/doc/dict.md).

## Terms

**Axis** A variation dimension in a `Matrix`. The `axis` function pairs selected values with candidate hints. An
`ExpandedAxis` reports the origin (`values` or `computed`) and the remaining candidates, if any. _Avoid_: Dimension,
param axis

**Baseline** A saved `SceneSnapshot` paired with its `Provenance` (`sumi.baseline/1`), used as the reference side for a
`Lock` or `SemanticDiff`.

**Bézier** A polynomial curve with two endpoints. A quadratic Bézier has one control point and a cubic Bézier has two.

**Bounds** The axis-aligned `{ x, y, width, height }` extent of geometry, stroke, or ink (`geometryBounds`,
`strokeBounds`, `inkBounds`, `localBounds`, `beforeBounds`, `afterBounds`). Keep W3C DOM's `getBBox()` name when calling
the browser API directly. _Avoid_: BBox

**Canonical hashes** The dual SHA-256 digests (`geometryHash` and `styleHash`) that separate geometry and layout changes
from appearance-only changes.

**Canvas** An immutable 2D sheet definition that combines `Paper`, `Margin`, `bleed`, `origin`, `scale`, and `unit`. It
exposes positioned `inner`, `trim`, and `bleed` rectangles.

**Cell** One expanded entry in a `Matrix` with its `variantId`, `renderOrderIndex`, `row`, `params`, `style`, `checks`,
optional `policy`, and `resolve`/`render` functions.

**Check** A constraint on geometry, style, or layout that emits a `Finding` for one Scene or an entire Matrix. _Avoid_:
Validation rule, lint rule

**Component** A pure TSX function that converts typed inputs into a `VNode` subtree, such as `SVG`, `Layer`, `Repeat`,
`Tile`, `Hatch`, or `Path`. _Avoid_: Widget

**Derender** Safe, `eval`-free ingestion of external SVG files (such as Inkscape or Adobe Illustrator documents) into
`VNode` trees (`parse`, `include`, `extract`, `replaceChildren`, `scopedStyle`, `<Imported>`, `Raw`) or formatted `.tsx`
source (`decompile`).

**Dialect** A specialized `Extension` that adds XML namespaces, permitted element or attribute grammar, and optional
root metadata (such as `inkscape` or `rdf`) to pure W3C SVG.

**doc** Author-provided text that explains design intent, terminology, or editing constraints for a file, group, or
element. The SVG source spelling is `_:doc`.

**Drawing** The default export (or a named `Entry` in a multi-entry workbench `Source`) of a drawing file, either a
static `Document` or a `ParametricDrawing` built with `SVG({ params, ... }, body)`. Authors can share named Components
and helpers in the same file. _Avoid_: Template

**Extension** A stateless document pipeline hook passed explicitly to `core` (such as a post-normalize transform, lint
pass, or XML `Dialect`) with zero global registry. _Avoid_: Plugin

**FeedbackPacket** A transport-agnostic payload (`sumi.feedback/1`) that carries user directives, `Draft` or `Review`
annotations, measurements, `Matrix` or `Diff` selections, `Lock` updates, and `LiveAttention` context in trim-relative
millimeters and degrees.

**Finding** A structured result from a `Check`. It contains a status (`pass`, `warn`, `fail`, `needs-dom`), measured
values, targets, and optional `suggest` patches.

**Grid** An immutable subdivision of a rectangular area into major and minor horizontal, vertical, and border lines.

**Handle** A declarative `<Handle />` meta-node (`vary` or `solve`) inside a `ParametricDrawing`. It maps canvas pointer
drags to constrained `Param` updates and stays out of exported SVG.

**Inventory** Physical millimeter measurements for one `Scene` grouped by production mode (`plotter`, `laser`, and
`print`).

**LiveAttention** Compact deictic telemetry (`sumi.attention/1`: `surface`, pointer and hover coordinates, hovered
`stableKey`, active selections, and optional `deskStream` updates) streamed from a companion workbench without
screenshots.

**Lock** A regression guard on an element (`stableKey`), a `Variant` (`variantId`), or a scoped element (`variantId`
plus `stableKey`, such as `front#cut_outline`) that fails on unintended drift. _Avoid_: Freeze, frozen key

**Margin** Immutable four-edge spacing `[top, right, bottom, left]` resolved from one to four lengths or facing edges
(`top`, `bottom`, `inside`, `outside`, `side`).

**Matrix** A default export (or named `Entry` in a multi-entry workbench `Source`) that produces Variants from drawings
or render functions through `cartesian`, `collection`, or `assembly` expansion. _Avoid_: Spec (for Matrix), catalog,
series

**NodeMeta** Per-occurrence metadata computed during `PreRender` (`stableKey`, `origin`, optional `fillable`,
`strokeWidthLocked`, `strokeWidthParam`, and `source`).

**Occurrence** One normalized, placed element instance in a `PreRender` tree. Reusing a shared `VNode` produces distinct
occurrences with independent `NodeMeta`.

**Overlay** An ephemeral agent-to-human visual layer (`OverlayPacket`, `sumi.overlay/1`) drawn in trim-relative
millimeters (`callout`, `dimension`, `construction`, `ghost`, `questionPin`) that stays out of exported SVG.

**PaintRules** A validated selector-to-paint override map (`fill`, `stroke`, `fillOpacity`, `strokeOpacity`,
`strokeWidth`, `strokeLinecap`, `strokeLinejoin`, `dash`, `opacity`, `visible`) used by `Profile` presets, `Matrix`
rules, `Variant.rules`, and `withStyles(doc, { paint })`.

**Paper** Immutable sheet dimensions (`width`, `height`, `unit`, `name`) with orientation helpers (`portrait()`,
`landscape()`, `with()`).

**Param** A typed structural or geometric input (`Params` in prose, `params` in code) declared by a `ParametricDrawing`
or `Matrix`. It can alter coordinates and `geometryHash`. _Avoid_: Knob (for declared Drawing Params)

**ParametricDrawing** A callable `Drawing` created by `SVG({ params, ... }, body)` that carries `params`, `style`,
`profiles`, `checks`, and optional `exclude`.

**Path location** A position on one edge of a particular path value. Its edge and parameter identify the branch at a
crossing.

**Path node** An on-curve endpoint in an editable path. A node can have incoming and outgoing Bézier controls. A
[Handle](doc/spec/protocol.md#handle-interaction) binds a gesture to Params.

**Policy** A composable set of `Check` definitions, such as `builtin.print`, `builtin.plotter`, or `builtin.laser`,
composable with `.extend(...)` and evaluated on one `Scene` or a `Matrix`.

**Prelude** The set of authoring names that a Sumi loader imports into a TypeScript module when the author uses them
without a local binding. The package exports the list as `prelude` and the matching types through
`@elifba/sumi/prelude`. The [math](doc/spec/drawing.md#math) namespace `M` operates on numbers. The
[geometry](doc/spec/drawing.md#two-dimensional-geometry) namespace `G` operates on points, vectors, and shapes.

**PreRender** The validated, normalized intermediate tree produced by `preRender(document, options)` before SVG
serialization, DOM mounting, `Scene` measurement, or artifact export.

**Profile** A named appearance preset (such as `outlined`, `filled`, or `dark`) declared on a `ParametricDrawing` that
changes `styleHash` without changing `geometryHash`. _Avoid_: Skin, theme

**Proof** A printable `Drawing` or `Variant` output (`render --proof`) stamped with four corner fiducials and a compact
`Provenance` tag for physical review or real-pen testing. _Avoid_: Proof sheet, test printout

**Provenance** A record of the source, engine version, full geometry and Style digests, and available input fingerprints
for one render of a Drawing or Matrix cell.

**Rule** Authored customization logic inside a `Matrix` that adapts `params`, `profile`, `style`, or `rules` for
matching `Variant` subsets with human-readable `intent` text. _Avoid_: Check, policy rule

**Ruler** Helper that computes evenly spaced positions, subdivisions, and tick coordinates along a span.

**Scene** The inspection model for one render. It tracks occurrences, physical millimeter measurements, and unresolved
bounds.

**SceneSnapshot** The serializable state of a Scene (`sumi.scene/1`), with optional DOM measurements. A full-precision
SceneSnapshot and the corresponding Provenance together form a `Baseline`.

**SemanticDiff** A structured comparison (`sumi.diff/1`) between two rendered outputs keyed by `stableKey` and dual
hashes (`geometryHash`, `styleHash`). It emits a top-level `verdict` and element delta groups.

**stableKey** The deterministic selector path identifying an `Occurrence` across renders, snapshots, locks, and diffs.

**Style** Editable appearance fields declared on a `ParametricDrawing` (`style: { ink: color("navy") }`), as well as the
authored `<Style>` component holding `StyleRules`. Both affect `styleHash` without changing geometry (except typography
and text positioning rules). _Avoid_: Skin

**StyleRules** A validated selector-to-declaration map used by `<Style rules={...}>` and `withStyles(doc, { rules })`
that can include typography and layout properties.

**SVGX** A Sumi source module with the `.svgx` extension. It uses TSX with the Prelude and can end in a Drawing
expression. The `svgx` executable writes the resulting SVG.

**Variant** One render of a Drawing or Matrix cell (`sumi.variant/1`) with its effective `params`, `profile`, named
`style`, selector `rules`, serialization `precision`, and `Provenance` for replay. _Avoid_: Recipe

**VNode** An immutable virtual node describing an SVG element, text, comment, CDATA, XML declaration, `<Style>`,
definition, or `<Handle />` before `PreRender`.
