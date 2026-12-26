---
state: active
created: 2026-12-16
updated: 2026-12-24
---

# Drawing specification

This document specifies the `core`, `math`, `geometry`, `canvas`, `extension`, `component`, `derender`, and `export`
boundaries for a pure 2D SVG `Drawing`. Parametric `Variant` definitions and multi-variant `Matrix` expansion live in
the [Matrix specification](matrix.md). See [Drawing authoring](authoring.md), including
[repetition](authoring.md#reuse-and-repetition) and [placement](authoring.md#placement-and-transforms).

- [Ownership and boundaries](#ownership-and-boundaries)
- [Authoring in TSX](#authoring-in-tsx)
  - [Prelude](#prelude)
- [TSX runtime and VNode tree](#tsx-runtime-and-vnode-tree)
- [SVG formatting](#svg-formatting)
- [Structural IDs, scope, and stableKey](#structural-ids-scope-and-stablekey)
- [W3C SVG standard and PreRender](#w3c-svg-standard-and-prerender)
- [Typed Style and hoisting](#typed-style-and-hoisting)
- [Canvas, Paper, and Margin](#canvas-paper-and-margin)
- [Math](#math)
- [Two-dimensional geometry](#two-dimensional-geometry)
  - [Editable paths](#editable-paths)
  - [Locations and nodes](#locations-and-nodes)
  - [Path edits](#path-edits)
- [Components and Extensions](#components-and-extensions)
- [Derender](#derender)
- [Export](#export)
- [Proof registration](#proof-registration)

## Ownership and boundaries

1. **Pure 2D vector scope:** `sumi` targets print, pen plotters, laser or vinyl cutters, and 2D vector graphics. Solid
   3D modeling is out of scope.
2. **Side-effect-free drawing files:** A `Drawing` module exports one default static `<SVG />` tree or parameterized
   `SVG(...)` definition with no disk writes.
3. **Zero output pollution:** `exportSVG(vnode)` writes pure W3C SVG only. It never writes synthetic IDs or
   `data-sumi-*` attributes.

## Authoring in TSX

Start a small Drawing with ordinary SVG tags inside `<SVG>`. The Sumi loader supplies `Canvas` and `SVG` from the
[Prelude](#prelude). A reader can find a dimension, change it once, and see which shapes move. Here `pitch` sets the
distance between the dot centers. Increasing it moves the right dot and widens the sheet by the same amount.

```tsx
const pitch = 18
const margin = 6
const canvas = Canvas({ width: pitch + 2 * margin, height: 2 * margin })

export default (
  <SVG canvas={canvas}>
    <Tile.X def="dot" n={2} x={margin} d={pitch}>
      <circle cy={margin} r={2} />
    </Tile.X>
  </SVG>
)
```

Keep related geometry and its calculations together. Use a named `Component` for a recognizable part of the drawing. Use
`Tile` for placements of one definition or `Repeat` for a sequence of related shapes. Keep the count or
[span](authoring.md#fill-a-span) and spacing visible at the call site. Expose adjustable inputs through
[`SVG(...)`](matrix.md#authoring-api) when callers need them. Static drawings need no parameter schema, `Matrix`, or
generated `VNode` records in the source. These are authoring guidelines. `PreRender` checks the resulting document.

### Prelude

The [Sumi loaders](cli.md#invocation-and-input-kinds) resolve these names from `@elifba/sumi` in `.svgx`, `.tsx`, `.ts`,
and extensionless Sumi scripts. Each module has its own bindings. Explicit imports, local declarations, and function
arguments take precedence in their scopes.

For operations with [axis variants](../spec.md#naming-conventions), the Prelude supplies only the family name. Resolve
the family once and let normal property access select `.X` or `.Y`. A local binding for the family also supplies its
members.

- Use `Canvas`, `Paper`, `Margin`, `Grid`, and `Ruler` for the sheet and layout.
- Use `SVG`, `Layer`, `Path`, `Hatch`, `Repeat`, `Tile`, `Style`, `XMLDecl`, `CDATA`, and `def` for content.
- Use `Scene(drawing)` to [measure a definition](authoring.md#measure-a-definition) or inspect the drawing.
- Use `M` for [math](#math), including angles in degrees, rounding and grid steps.
- Use `G` for geometry values and types such as `G.hatch` and `G.Line`.
- Use `place`, `inset`, and `geometric` for geometry and the [input builders](authoring.md#editable-inputs) for Params.
- Use `matrix`, `axis`, and `rule` for [Matrix expansion](matrix.md#matrix-expansion-models).

For editor support and type checks, install `@elifba/sumi` and give the Drawing directory its own `tsconfig.json`.

```json
{
  "compilerOptions": {
    "module": "NodeNext",
    "target": "ES2024",
    "strict": true,
    "noEmit": true,
    "jsx": "react-jsx",
    "jsxImportSource": "@elifba/sumi",
    "allowImportingTsExtensions": true,
    "types": ["@elifba/sumi/prelude"]
  },
  "contentMappers": [{ "package": "@elifba/sumi" }]
}
```

Add any other required type packages to `types`. The declarations apply to every file in this TypeScript project. They
reuse the types of the package exports, including the `Canvas`, `Paper`, `Grid`, `Margin`, and `Scene` type names. For
SVGX, use TypeScript 7.1 or later and run `tsc --runExternalCode` in a trusted project. This flag permits the compiler
to run the configured mapper. For plain TSX, omit `contentMappers` and run `tsc --noEmit`.

TypeScript only adds the JSX runtime imports when it emits JavaScript. For code that runs outside a Prelude-aware
loader, write explicit imports such as `import { Canvas, SVG } from "@elifba/sumi"` and omit `@elifba/sumi/prelude` from
`types`. Keep explicit imports in `.js` and `.mjs` files.

## TSX runtime and VNode tree

When `tsconfig.json` sets `"jsx": "react-jsx"` and `"jsxImportSource": "@elifba/sumi"`, TSX tags compile to a plain
`VNode` runtime (`core/jsx/runtime.ts`) without React. Function components take typed props and return `VNode` subtrees
without `instance_eval` or implicit `self`.

The `jsx` and `jsxs` runtime functions evaluate function components eagerly. They normalize nested arrays, `<Fragment>`,
omitted booleans or `null` or `undefined`, text, and numeric `0` (preserving `0`). An explicit `kind` field keeps
meta-nodes and XML nodes separate from namespaced SVG elements, and solver callbacks stay out of serializable trees.

The `<SVG>` component associates a runtime descriptor with its root `VNode`. The
[CLI loader](cli.md#invocation-and-input-kinds) recognizes a static Drawing by this descriptor, either on the default
export itself or on the single root of a document fragment. The [Derender](#derender) constructor uses the same
descriptor for a reconstructed document. Keep the descriptor out of SVG attributes and serialized output.

```ts
export type NodeMeta = {
  readonly stableKey: string
  readonly fillable?: boolean | "mixed"
  readonly strokeWidthLocked?: boolean
  readonly strokeWidthParam?: string
  readonly origin: "authored" | "derendered"
  readonly source?: { readonly file: string; readonly line: number; readonly column: number }
}

export type VNode =
  | {
      readonly kind: "element"
      readonly tag: string
      readonly attrs: Readonly<Record<string, unknown>>
      readonly children: readonly VNode[]
    }
  | { readonly kind: "text" | "comment" | "cdata" | "xml-decl"; readonly text: string }
  | { readonly kind: "style" | "handle"; readonly attrs: Readonly<Record<string, unknown>> }
```

`VNode` records are immutable authoring values with no per-occurrence mutable `meta`. A document normalization pass
resolves scopes, hoists styles and `def(...)` entries, and builds a separate occurrence `NodeMeta` table. Reusing one
`<path id="./rib" />` under `left` and `right` yields two distinct occurrences without mutating shared authored nodes.

In development builds (`"jsx": "react-jsxdev"`), `jsxDEV` (`core/jsx/dev.ts`) records exact source file and line numbers
when the transformer supplies them. Raw XML uses explicit nodes (`<Comment>`, `<CDATA>`, `<XMLDecl>`). A document
fragment contains an optional initial `<XMLDecl>`, zero or more `<Comment>` nodes, and one `<svg>` root, in that order.
Validate the entire sequence before consuming the root. Only the root enters the Scene and the DOM mount. Runtime-only
bindings, including solver functions, stay in a side table.

Static strings and conditional arrays work for `class` and `points` attributes to keep source readable. JSX `key` stays
distinct from SVG `id` and `<Repeat keys={...}>`. The automatic runtimes consume a separate JSX key without emitting it.
The root `@elifba/sumi` entry also exports `createElement` for the spread-before-key emit path. It normalizes children
and removes the JSX key under the same rules. Consume the development arguments `__source` and `__self` before SVG
validation. Retain only the source location in `NodeMeta`. If the transformer omits it, leave `source` absent.

**Multi-mount browser isolation:** `mountSVG` (`@elifba/sumi/dom`) stores per-occurrence `NodeMeta` in
`WeakMap<SVGElement, NodeMeta>` per mount. When a host shows multiple SVGs at once (such as `Matrix` cards or `Diff`
sides), each live SVG mounts in an isolated DOM tree. Shadow DOM, `<iframe>`, or raster previews prevent duplicate SVG
ID and `<style>` selector collisions.

Call `mountSVG(document, host, options?)` with a dedicated HTML host. The function validates the document before it
attaches an open shadow root or replaces the previous SVG in that host. It returns the live SVG `root`, the `meta` map,
and the validated `tree` for `Scene(mount.tree)`. Read the metadata of a hit with `mount.meta.get(element)`. Use a
separate host for each simultaneous mount.

**Numeric precision:** Geometric math runs in full IEEE 754 `number` precision. `exportSVG(vnode, { precision: 4 })`
rounds numeric SVG attributes and parsed numeric values inside `d`, `points`, transforms, and CSS lengths to `precision`
decimal places (default `4`, integer from 0 through 100). Round the shortest round-tripping decimal representation to
nearest, with ties away from zero. Reject nonfinite numbers. The serializer strips trailing fractional zeros, normalizes
`-0` to `0`, and keeps IDs, text content, and private metadata strings verbatim. Unit rules live under
[Canvas, Paper, and Margin](#canvas-paper-and-margin).

## SVG formatting

`exportSVG` formats the validated document in `core` without external dependencies. With fixed inputs and precision,
Node, Bun, and browser hosts emit identical UTF-8 bytes. A reader can follow each placement back to its definition in
the file. For example, the group in the [static Drawing](#authoring-in-tsx) reads as follows.

```xml
<g id="dots">
  <use href="#dot" x="6"/>
  <use href="#dot" x="24"/>
</g>
```

- Indent child elements by two spaces. Put each sibling on its own line. Use double quotes, `/>` for empty elements, LF
  line endings, no trailing layout spaces, and one final LF.
- Keep a start tag or empty element on one line when it fits in 120 characters. Count Unicode code points after XML
  escaping, including indentation. Apply this rule to the root too. For a longer tag, put each attribute on a separate
  line one level deeper. Align the closing `>` or `/>` with the opening `<`. Never split an attribute value to fit the
  line.
- For authored elements, emit `xmlns` first when present. Sort `xmlns:*` declarations by prefix in ascending UTF-16 code
  unit order, independent of locale. Then emit `id`, `href`, `xlink:href`, and `class` when present. Keep the remaining
  attributes in construction order.
- For imported (`derendered`) elements, emit `xmlns` first when present, sort `xmlns:*` declarations by prefix in
  ascending UTF-16 code unit order, emit `id`, `href`, `xlink:href`, and `class` when present, and sort the remaining
  attributes by `(namespacePrefix, localName)` in ascending UTF-16 code unit order with unprefixed attributes first.
- Format parsed path commands and operands with single spaces (`d="M 0 6 L 90 6"`). Preserve command case, arc flags,
  and subpath boundaries.
- In the [hoisted stylesheet](#typed-style-and-hoisting), start each rule on its own line. Indent each declaration one
  level inside the rule, with a space after the colon and a final semicolon. Preserve cascade order.
- Content takes precedence over layout. Preserve imported child order and external CSS. Never insert or remove
  whitespace in mixed content, text nodes, `<text>`, `<tspan>`, `xml:space="preserve"` subtrees, comments, or CDATA.
  Keep short text such as `<title>Dot</title>` with its tags.

## Structural IDs, scope, and stableKey

Resolve authored IDs and references before hoisting. An element with an explicit ID opens a scope for its children.
Resolve its own attributes in the parent scope. Named Repeat entries open one scope per iteration.

- **Plain `id`:** Simple IDs stay verbatim, such as `id="frame"`, `id="Guides"`, and `id="Slants"`.
- **Hyphen (`-`) for words and repeat counters:** Local IDs use `kebab-case`. A named `<Repeat id="slant-row" n={3}>`
  sets scopes `slant-row-0`, `slant-row-1`, and `slant-row-2` (with optional `start` or `keys`), so `./part` inside it
  resolves to `slant-row-0_part`.
- **Underscore (`_`) for scope boundaries only:** Scoped composition separates ancestor segments with `_`, as in
  `left_rib` and `row-2_col-3_dot`. Authored local IDs cannot contain `_`.

Relative scope markers work in `id`, `url(#...)`, `href="#..."`, `xlink:href="#..."`,
`<Style rules={{ "#./...": ... }} />`, and `<Handle id="./..." />`:

- Repeat keys replace the decimal counter. Require distinct nonempty strings of ASCII letters, digits, or hyphens. A
  keyed Repeat provides persistent anchors only to children with explicit relative IDs.
- `./part` joins the nearest ancestor scope with `_`, or writes plain `part` at root level.
- `../part` moves up one scope level before joining. If a path steps past the root scope, `Validate` fails.
- Scope-less `<g>`, `<Fragment>`, and function components pass the current scope down unchanged.
- When a child inside an anonymous `<Repeat n={3}>` uses `./`, the repeat injects the index (`gallery-0_part`, or
  `part-0` at root). If `part-0` at root collides with an authored sibling, `Validate` fails. When children declare no
  `id`, no `id` enters the SVG.

Resolve scopes before hoisting. Collect reachable `def(...)` declarations once per document. An import alone never
registers a global definition. Preserve underscores and dots in external IDs. CSS escapes literal dots. In `inspect`,
`#ZIGZ.DOWN` is a literal ID.

Every rendered occurrence receives a deterministic, class-independent `stableKey` inside `NodeMeta` and `SceneSnapshot`:

- Nodes with a resolved SVG `id` take `#<id>`, such as `#frame` or `#left_rib`.
- Anonymous nodes build a `/`-separated path from the nearest ancestor `#<id>` (or `/svg` when no ancestor has an `id`).
- Under each parent, an only child of its tag uses `tag`. Siblings that share a tag use 0-based `tag[i]` (such as
  `#slant-row-2/path` or `#Squares/path[0]`).

For a `use` instance, prefix the referenced root key with the placement key and `/`. For example, `#dot-2/#dot/circle`
identifies the circle in the second placement. Apply the same rule recursively. The Scene links each instance to its
definition. The mount maps the actual `use` element to its placement. A hit on that element alone cannot identify a
specific descendant of its instance.

Because `stableKey` ignores CSS `class` attributes, style edits do not break element anchors. If a sibling is prepended,
anonymous keys shift. Use explicit IDs for persistent targets. If an anonymous path loses its unique correspondence,
detach its pins and report its Locks as ambiguous. A reused array index alone cannot establish identity.

## W3C SVG standard and PreRender

Static JSX types catch misspelled identifier attributes and wrong value types on declared attributes. Because TypeScript
permits unknown hyphenated JSX names (such as `stroke-wdith`), `JSX.IntrinsicElements` and runtime `PreRender` tables
derive from one versioned SVG vocabulary.

For authored paint, use local `url(#id)` references to `pattern` or `radialGradient` definitions. Gradients contain
`stop` elements. A `textPath` inside `text` references a local path. Circles accept a CSS drop shadow with pixel
offsets, a pixel blur radius and an RGBA color. Keep the import filter's separate restrictions on external markup.

All public serialization, mount, and export paths invoke `PreRender` (`lib/src/core`, exposed via `@elifba/sumi/core`):

- **Validate:** Enforces hyphenated attribute names, spreads, namespace bindings, mandatory W3C element content-model
  nesting, and unique resolved IDs. Authored local ID segments must match `^[A-Za-z][A-Za-z0-9-]*$`, so authored
  resolved IDs match `^[A-Za-z][A-Za-z0-9-]*(?:_[A-Za-z][A-Za-z0-9-]*)*$`. When external passthrough IDs from `Derender`
  keep structural `origin: "derendered"` provenance and are valid XML `NCName` values, they stay verbatim. `Validate`
  also rejects broken `url(#...)`, `href="#..."`, or `xlink:href="#..."` references, invalid `../` scope depth,
  conflicting `def(...)` IDs, and duplicate `<Handle />` IDs.
- **Lint:** Emits non-fatal advisory warnings only, such as empty layers, zero-dimension shapes, or hidden geometry.

## Typed Style and hoisting

Use `decodeRules(input)` for JSON rules and `decodePaintRules(input)` to narrow an unknown Profile. Both validate
selectors, properties and values. `mergeRules(base, overrides)` merges properties per selector in first declaration
order. Use separate Style blocks when the cascade requires a later rule. `scopedCSS("#Draw", rules)` emits descendant
rules for a screened external stylesheet. It accepts a single group ID and absolute simple selectors. Use the result as
text and validate the composed SVG.

Authoring APIs never accept raw CSS strings. Use SVG spelling for element attributes and CSS properties (`stroke-width`,
`stroke-dasharray`, `fill-opacity`, `viewBox`). Use a [Dialect](#components-and-extensions) for namespaced extensions
such as `inkscape:label`. Typed `Style` rule objects (`drawing.style`, `<Style rules={...} />`, `drawing.profiles`,
`Rule` `style`, and `Variant.style`) use camelCase keys that `sumi` compiles to concrete CSS without `var(...)`:

- `fill` maps to `fill`
- `fillOpacity` maps to `fill-opacity`
- `stroke` maps to `stroke`
- `strokeWidth` maps to `stroke-width` (non-geometric appearance weights only)
- `strokeOpacity` maps to `stroke-opacity`
- `strokeLinecap` maps to `stroke-linecap`
- `strokeLinejoin` maps to `stroke-linejoin`
- `dash` (`"solid" | "dashed" | "dotted" | readonly number[]`) maps to `stroke-dasharray` in active canvas units
- `opacity` maps to `opacity`
- `visible: false` emits `display: none` (`visible: true` restores display on that element without overriding a hidden
  ancestor)

Six additional typography and layout keys apply only to authored rules in `drawing.style` and `<Style rules={...} />`.
Reject all six keys in `drawing.profiles`, `Rule` `style`, and `Variant.style`:

- `fontFamily` (`string`) maps to `font-family`. Reject empty strings, leading or trailing whitespace, ASCII control
  characters (including `\0`, `\r`, and `\n`), and `;`, `{`, `}`, `,`, `"`, `'`, or `\`. Emit the generic CSS family
  keywords `serif`, `sans-serif`, `monospace`, `cursive`, `fantasy`, and `system-ui` unquoted. Wrap every other family
  name in double quotes (for example `"Operator Mono Lig"`).
- `fontSize` (`number | string`) maps to `font-size`. Accept a finite non-negative `number` or a string matching
  `^(?:0|[0-9]+(?:\.[0-9]+)?(?:px|pt|mm|cm|in))$`.
- `fontWeight` (`"normal" | "bold" | number`) maps to `font-weight`. Emit `"normal"` or `"bold"` unchanged. For a finite
  `number` from `1` through `1000`, round it under the [numeric precision rule](#tsx-runtime-and-vnode-tree) and emit it
  without a unit (for example `300`). Reject numbers outside `1` through `1000`, nonfinite numbers, and other strings.
- `letterSpacing` (`number | string`) maps to `letter-spacing`. Accept a finite `number` or a string matching
  `^(?:0|-?[0-9]+(?:\.[0-9]+)?(?:px|pt|mm|cm|in))$`.
- `textAnchor` (`"start" | "middle" | "end"`) maps to `text-anchor` unchanged.
- `overflow` (`"visible" | "hidden" | "scroll" | "auto"`) maps to `overflow` unchanged.

In an SVG stylesheet, `px` denotes one local SVG user unit (one `canvas.unit` on an `<SVG canvas={canvas}>` root whose
viewport uses that unit). For `fontSize` and `letterSpacing`, round each numeric value to `precision` decimal places
under the [numeric precision rule](#tsx-runtime-and-vnode-tree). If the rounded value is `0`, emit `0` without a unit
(so `letterSpacing: 0` emits `0`). For a non-zero bare `number`, append `px` (so `fontSize: 2.8` emits `2.8px` and
`fontSize: 5` emits `5px`). For a non-zero length string, keep its explicit unit unchanged (for example `2.8px` or
`2.5pt`). Explicit `pt`, `mm`, `cm`, and `in` strings remain CSS absolute lengths (`1 in = 96 px` in local user units).
Reject negative `fontSize` values, nonfinite numbers, unitless non-zero strings, scientific notation, whitespace,
uppercase units, relative units such as `em`, `rem`, or `%`, CSS functions such as `calc(...)` or `var(...)`, and
keywords.

Resolved values of `fontFamily`, `fontSize`, `fontWeight`, `letterSpacing`, and `textAnchor` enter the `geometry`
projection as font-metric and text-positioning inputs in [Canonical hashes](matrix.md#canonical-hashes). The resolved
value of `overflow` enters the `style` projection. Because `drawing.profiles`, `Rule` `style`, and `Variant.style`
reject all six keys, `Profile` switches and `Variant` overrides cannot alter font metrics or layout clipping. A saved
`Variant.style` records only effective overrides using the ten appearance keys above. During replay, rendering the
drawing source restores `drawing.style` and `<Style rules={...} />` before applying the selected `Profile` and saved
`Variant.style` overrides.

**Cascade.** Typed selectors accept `*` (universal), a single tag, a class, or an ID (including scoped ID references
before resolution). Reject `*` in `drawing.profiles`, `Rule` `style`, and `Variant.style`. Reject raw inline `style`
attribute strings on authored elements. When one element overrides a shared rule, add a `#id` or class selector rule in
`drawing.style` or `<Style rules={...} />` (including scoped `#./...` references inside `<Style rules={...} />`). Keep
each block's declaration order. Never coalesce repeated selectors across intervening rules. Map `solid` to `none`,
`dashed` to `4 2`, and `dotted` to `1 2` in active units. Reject empty, all-zero, negative, or nonfinite dash lists.

Keep external stylesheets and inline declarations in their original context. For authored content, emit `drawing.style`,
then typed blocks in document order, then the selected Profile and effective Variant overrides. Preserve authored
selector order. For the final merged `Variant.style` map only, emit selectors in ascending UTF-16 code unit order so
JSON key order cannot change the cascade on replay. Resolve CSS inheritance, importance, specificity, presentation
attributes, and inline styles before computing appearance. If a higher-priority declaration blocks a requested edit,
report the conflict. Do not report an ineffective edit as applied.

Only Derender accepts external CSS. Resolve geometry properties such as `r`, `width`, and `d` before computing geometry.
If supported static processing cannot determine a property, mark dependent measurements unresolved. Exclude such output
from definitive hashes and automatic repairs.

**Fill editing.** Sumi preserves authored SVG fill on open paths and polylines under W3C SVG2 implicit fill closure. The
`fillable` field in `NodeMeta` and `Scene` is a per-target editing hint derived across `g` and `use` with cycle
protection. Rectangles, circles, ellipses, polygons, and paths with every subpath explicitly closed support fill edits.
Lines, polylines, and paths with open subpaths do not. Report `"mixed"` for heterogeneous targets. Disable group fill
controls unless all relevant leaves support them. Never close a path or clear its authored fill to enforce an editing
hint.

**Geometric widths.** A computed number carries no dependency information. Authors bind a geometry-dependent width with
`stroke-width={geometric(frameWidth)}` or explicitly name the backing parameter with
`stroke-width={geometric(frameWidth, "frameWidth")}`. The `geometric` helper marks the value for the resolution pass and
records `strokeWidthParam` in `NodeMeta` only when the author passes that optional parameter name. Never infer a Param
binding from numeric equality alone. Emit only the numeric width in SVG. Ordinary numeric presentation attributes remain
editable. Propagate the restriction to affected descendants and placements. Reject any Style, Profile, or Rule override
that changes a protected width, including through a class or ancestor. Report `strokeWidthLocked` for those targets. A
Param change can update both inset and width. Preserve imported presentation attributes as data without inferring a
Param dependency.

**Hoisting order:** After ID scope resolution completes, `sumi` collects `<Style>` and `def(...)` entries in pre-order
traversal. For authored roots, emit `<title>`, `<desc>`, RDF metadata, root definitions, the hoisted stylesheet, and
then the body. Combine existing undocumented root definitions with collected declarations. Do not place collected
definitions inside a root `<defs>` that carries `doc`. Deduplicate `def(...)` entries by resolved ID and keep the first
occurrence. Compare definition and descendant `doc` text and enclosing documented author scopes during deduplication.
Conflicting definitions or conflicting author scopes with the same ID fail `Validate`. Preserve each definition's
authored ancestor scopes for `scene.doc`. Keep nested definitions in their local scope. Preserve imported child order
during round trips.

## Canvas, Paper, and Margin

`Paper`, `Margin`, and `Canvas` are immutable value objects derived from `onyx` with explicit layout boxes, origins,
facing spreads, and content sizing:

- **Validation, defaults, and rotation:** `Paper` `width` and `height` must be finite and positive (default
  `unit: "mm"`, `name: "custom"`). `Margin` and bleed take one to four finite nonnegative sides in CSS order. Only
  `Margin` reduces `inner` (`left + right < width`, `top + bottom < height`). `bleed` expands outward from `trim` with
  non-negative sides (default `0`). `rotate()` swaps dimensions and rotates both `Margin` and `bleed` clockwise by 90
  degrees (`[top, right, bottom, left]` becomes `[left, top, right, bottom]`), even on squares. Resolve facing sides
  before rotation. Rotate an explicit trim origin as `[−oy − height, ox]` about local zero. Recompute named origins.
  `portrait()` and `landscape()` leave squares and matching orientations unchanged. `.with(...)` returns a new value.
- **`Paper` type and presets:** `Paper` acts as both TypeScript type and value with zero global mutable registry.
  Authors use read-only presets (`Paper.a3`, `Paper.a4`, `Paper.a5`, `Paper.a6`, `Paper.us`, `Paper.business`,
  `Paper.icon64`) or create local sizes via `Paper({ width, height, unit, name })`. Pass a size to `Canvas(Paper.a4)` or
  add layout options with `Canvas({ ...Paper.a4, margin: [5, 10] })`.
- **Positioned boxes (`inner`, `trim`, `bleed`):** `Canvas` exposes `inner`, `trim`, and `bleed` as positioned `Rect`
  values in active units. After conversion to PDF points, they supply the PDF `ArtBox` (`inner`), `TrimBox` (`trim`),
  and `MediaBox` (`bleed`). Use the bleed box for the viewport and default `viewBox`. An explicit
  [viewBox](authoring.md#canvas-and-coordinates) maps local coordinates into this viewport. Divide its width and height
  by `scale` for the physical viewport and its `x y width height` as unitless `viewBox` values. With zero bleed, this
  box equals `trim`, including the offset from `origin`.
- **First-class `origin`:** `Canvas` stores `origin` to set the top-left coordinate of `trim`. Allowed values are
  `"inner"` (default, `(-left, -top)` so `inner` starts at `(0, 0)`), `"paper"` (`(0, 0)`), `"center"`
  (`(-width / 2, -height / 2)`), or `[ox, oy]`.
- **Facing spreads:** `Margin` accepts `{ top, bottom, inside, outside }` with `side: "recto" | "verso"`. `recto` maps
  `left = inside` and `right = outside`. `verso` maps `right = inside` and `left = outside`.
- **Units and physical protocol coordinates:** Bare numbers inside a `Drawing` use `canvas.unit` (`"mm"`, `"cm"`,
  `"in"`, `"pt"`, `"px"`, default `"mm"`). Convert mixed units explicitly with `convertUnit(value, from, to)` or
  `canvas.toUnit(value, from)` using exact constants (`1 in = 25.4 mm = 72 pt = 96 px`, `1 cm = 10 mm`). Length Params
  convert to Canvas units before the body runs. Physical protocol coordinates measure millimeters from `trim`'s top-left
  corner (`x` right, `y` down). Every `Scene` publishes forward and inverse transforms between local coordinates,
  document millimeters, and PDF points (bottom-left origin relative to `MediaBox`). Use `G.apply(matrix, point)` with
  the `scene.canvas` matrices `localToMm`, `mmToLocal`, `mmToPDF`, and `pdfToMm`. Local coordinates use the root SVG
  user space.
- **Architectural scale:** Set a finite positive `scale` for a 1:`scale` drawing (default 1). Paper dimensions, margins
  and bleed inputs use paper units. The positioned boxes and explicit origin use drawing units. At `scale: 50` on a
  millimeter sheet, a length of 5000 prints at 100 mm. Use `canvas.toUnit` to express a paper length in drawing units
  and `convertUnit` for unit conversion alone. Scene snapshots omit `scale` at 1.
- **Content-fit sizing (`Canvas.fit`):** `Canvas.fit(bounds, { padding: 0, unit: "mm", origin: "inner" })` computes a
  fitted `Canvas` from a measured `Rect` (`bounds`), translation, and nonnegative padding margins with zero SVG parsing.
  `scene` measures geometry bounds by default (or explicit ink bounds) in a known coordinate space, resolves missing
  viewports or font metrics before fitting, and propagates `needs-dom` when required measurements remain unknown. Keep
  explicit ink-fitted sheets fixed across later `Profile` changes, and reject empty or zero-area bounds. The root
  `@elifba/sumi` facade exposes `fitCanvas(document, options)`. It returns `{ status: "ok", canvas, transform }` or
  `{ status: "needs-dom" }`. Apply the affine `transform` to the original content once. Set `basis: "ink"` to include
  visible stroke extents. For percentage dimensions, supply `viewport: { width, height, unit }`.
- **Imported viewports and host metadata:** Unitless imported SVG viewports (such as `width="180" height="90"`) convert
  as CSS `px` at 96 DPI instead of assuming millimeters. Active `unit`, `origin`, `viewBox`, positioned `boxes`, and
  optional studio `medium` hints (`"paper"`, `"transparent"`, `"wood"`, `"acrylic"`, `"dark"`) flow through
  `SceneSnapshot.canvas`. Export the actual viewport and viewBox. Keep studio hints and inspection guides private.
  Compose nested viewport, `preserveAspectRatio`, and element transforms. Require a host viewport for unresolved
  percentages. Report unresolved physical dimensions until the host supplies it.

For a 100 × 60 mm sheet, use margins `[5, 8, 7, 10]`, bleed `[1, 2, 3, 4]`, and the inner origin. The inner size is 82 ×
48 mm. The viewBox is `-14 -6 106 64`. Local zero maps to document (10, 5) mm and PDF (14, 58) × 72 / 25.4 points.
Exclude screen zoom from both mappings.

## Math

Use `M` and `G` directly in the Prelude. An editor or a standalone TypeScript program can load the same functions
without loading the SVG renderer, a DOM or a JSX runtime.

```ts
import * as M from "@elifba/sumi/math"
import * as G from "@elifba/sumi/geometry"

const heading = M.wrap(350 + M.turn(350, 10) / 2)
const tip = G.snap({ x: 8.3, y: 1.8 }, 0.5)
const length = G.distance({ x: 0, y: 0 }, tip)
```

`M` accepts finite numbers. Invalid domains and undefined directions raise `RangeError`. Angles use degrees. For integer
degrees, sine and cosine preserve half-turn and complementary-angle identities. For example,
`M.sin(180 + a) === -M.sin(a)` and `M.cos(a) === M.sin(90 - a)`.

| Call                                               | Result                                                                                                                                         |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `M.sin(a)`, `M.cos(a)`                             | Exact values at multiples of 90°, including negative angles.                                                                                   |
| `M.tan(a)`, `M.cot(a)`                             | Tangent and cotangent. Tangent is undefined at odd multiples of 90°. Cotangent is undefined at multiples of 180°.                              |
| `M.asin(x)`, `M.acos(x)`                           | Inverse sine or cosine for inputs from −1 through 1.                                                                                           |
| `M.atan(x)`, `M.acot(x)`                           | Inverse tangent or cotangent. The cotangent branch runs from 0° to 180°.                                                                       |
| `M.atan2(y, x)`                                    | Signed direction of a nonzero vector, from −180° through 180°.                                                                                 |
| `M.radians(degrees)`, `M.degrees(radians)`         | Convert units. The Prelude functions `deg` and `rad` declare Params.                                                                           |
| `M.wrap(x, period = 360)`                          | Reduce a value to the interval from zero up to the positive period, excluding the period.                                                      |
| `M.turn(from, to)`                                 | Shortest signed turn in degrees. A half-turn returns −180°.                                                                                    |
| `M.round(x, digits)`                               | Round to 0 through 100 decimal places with the SVG decimal rule. Ties round away from zero.                                                    |
| `M.equal(a, b, tolerance)`, `M.zero(x, tolerance)` | Compare the absolute difference to a nonnegative tolerance in the same units. The boundary counts as equal.                                    |
| `M.clamp(x, min, max)`                             | Limit a value to an inclusive interval.                                                                                                        |
| `M.lerp(a, b, t)`                                  | Interpolate from `a` at zero to `b` at one. Values outside this range extrapolate.                                                             |
| `M.remap(x, from, to, start, end)`                 | Map between two linear scales, including reversed scales. The input endpoints must differ.                                                     |
| `M.count(span, step)`                              | Count whole positive steps in a nonnegative span. Include a quotient one floating-point step below an integer, so `M.count(0.3, 0.1)` gives 3. |
| `M.snap(x, step, origin = 0)`                      | Select the nearest grid value. The step must be positive. Half steps go toward positive infinity.                                              |

Grid indices must be safe integers. Account for rounding at the grid origin when resolving half steps.
`M.snap(1.15, 0.1, 1)` gives 1.2 and `M.snap(-10.05, 0.1, -10)` gives −10. Use `M.count` for complete intervals. A
cropped repeat can also start inside the last partial interval. Keep that placement rule separate.

Use these operations for [path construction](#editable-paths) and repeated marks.

- `M.lerpAngle(from, to, t, options?)` interpolates along the shortest signed turn and wraps the result. Use the default
  360° period for travel and `{ period: 180 }` for an undirected guide. Require a positive period. At half a period take
  the negative turn. As with `M.lerp`, allow extrapolation. `M.lerpAngle(350, 10, 0.5)` gives 0°.
- `M.steps(start, end, step, options?)` returns the values from `start` through the last complete step. Require
  `end ≥ start` and a positive step. Use integer indices and `M.count`. Use the exact `end` for an aligned last value.
  Account for rounding when subtracting a nonzero start. `M.steps(1, 1.2, 0.1)` gives `[1, 1.1, 1.2]`.
  `M.steps(0, 22, 5)` gives `[0, 5, 10, 15, 20]`. Apply the same default limit of 1000 results to `M.steps`,
  `path.along` and `path.ticks`. Accept a positive safe integer `limit` in the options for each call. Reject excess
  results before allocation.

## Two-dimensional geometry

The `geometry` module provides `Point`, `Vec`, `Polar`, `Line`, `Rect`, `Parallelogram`, `Circle`, `Ellipse`, `Arc`,
`Polygon`, `Polyline`, `Quadratic`, `Cubic`, `Bezier`, `Equation` and `Sweep`. Use `inset`, `anchors` and `place` for
layout. Angles use clockwise degrees in SVG y-down coordinates. `Line` is finite and directed, `Polar` carries length
and angle, and `Equation` represents an infinite carrier.

Use `G.distance(a, b)`, `G.midpoint(a, b)` and `G.lerp(a, b, t)` for points. `G.round(p, digits)` rounds both
coordinates. `G.snap(p, step, origin?)` accepts a uniform step or separate `{ x, y }` steps. The default origin is
`{ x: 0, y: 0 }`. `G.dot` returns the dot product. `G.cross` returns the signed determinant of two vectors.
`G.angle(a, b)` returns the signed turn from one nonzero vector to another. Positive turns are clockwise. Use the same
scaled Euclidean norm for distances, segment lengths and curve measurements across hosts.

`G.project(line, p)` gives the projection parameter on the infinite carrier. Zero denotes the start of the line and one
denotes its end. `G.closest(line, p)` returns the closest point on the finite line. Both operations require distinct
endpoints. `G.arc(from, to, parameters, map?)` returns the ellipse frame with `start` and signed `span` in degrees. The
`G.Arc` input describes the radii, axis rotation and SVG flags. The result gives the center, axis vectors `u` and `v`,
and endpoints `p` and `q` after the optional transform. The curve algorithms use radians internally. For short sweeps,
measure displacements from the first endpoint. Preserve the height of a nearly straight arc in its bounds, projections
and clipped intervals even when the center is far from the chord.

Use `G.vec({ length, angle })` for the Cartesian displacement and `line(from, { length, angle })` for a directed line.
Recover the length and clockwise angle with `G.polar(line)`. A zero-length line has no direction. `equation(line)`
returns the origin and a unit direction. `intersect(a, b)` returns the intersection of two infinite carriers or `null`
if there is no unique point. Treat directions as parallel when the absolute determinant of their unit vectors is at most
`32 * Number.EPSILON`. Reject parallel sides in `parallelogram` with `RangeError`.

`anchors(rect)` returns `topLeft`, `topRight`, `bottomRight`, `bottomLeft`, and `center`. For
`parallelogram(origin, base, side)`, the origin is A. The two `Polar` displacements run from A to B and from D to A. Use
`edges(shape)` for the directed lines of a Polygon or an open Polyline (`closed: false`).

`sweep(region, angle, step, origin?, limit = 1000)` returns a `Sweep`. Each row has a signed integer `index` and `spans`
in line direction. The row at index zero passes through the origin. Visit parallel lines at signed multiples of a
positive perpendicular step in increasing index order. Omit empty rows and tangencies. Keep separate interior spans for
concave shapes. Reject open regions and invalid steps. Apply the limit to both the number of candidate lines and the
total number of spans.

Use the top left corner of a `Rect`, the first point of a `Polygon` (`points` and `closed: true`), or the center of a
`Circle` or `Ellipse` as the default origin. `hatch(...)` returns the spans as one list of lines. Pass a rectangle to
`<Hatch box={...} />` or a closed region to `<Hatch region={...} />`. The component emits one path per span.
`inspect scan(...)` varies Params independently of this operation.

Compute tight curve bounds from endpoints and interior extrema within the directed arc or Bézier interval. Reject
nonfinite coordinates and undefined directions.

`Ruler` fits whole major intervals of `unit × multiple` into the available span. Split the remainder equally between the
two margins. Include both endpoints in minor and major ticks, including coincident ticks. With a span of 93, unit 1, and
multiple 10, the fitted length is 90 and each margin gains 1.5.

Use `Grid.local(area, unit, multiple)` to get a fitted `grid` at the origin and its separate `offset` in the sheet. Each
grid exposes `halves` between major lines and `border` at the outer edges. Pass a set of lines to
`Grid.ticks(lines, true)` to omit the center pair of endpoints when a line coincides with the midpoint.

Use `G.translate(dx, dy)`, `G.rotate(angle, x = 0, y = 0)` and `G.scale(sx, sy = sx, x = 0, y = 0)` to build affine
transforms. Rotation and scaling keep the pivot `(x, y)` fixed. A negative factor reflects the corresponding axis. For
example, `G.scale(-1, 1, 28, 0)` reflects points across the vertical line at x = 28. A zero factor produces a singular
transform. Use `G.compose(a, b)` to apply `b` first and then `a`. Use `G.apply(map, point)` for a point and
`G.inverse(map)` for the inverse of an invertible transform. Affine operations, `G.dot` and `G.cross` reject nonfinite
inputs and results with `RangeError`.

`G.fit(source, target)` returns the affine transform for a centered uniform fit of two rectangles (`xMidYMid meet`).
Both rectangles must have positive dimensions. The `points` attribute of `polygon` and `polyline` accepts the points of
a geometry shape, a flat list or a string. Sumi keeps coordinate pairs in their original order.

`G.Bezier` is the union of `G.Quadratic` and `G.Cubic`. The two endpoints belong to the edge. Use
`{ kind: "quadratic", control }` for one control and `{ kind: "cubic", first, last }` for two. `curvePoint`,
`curveBounds` and `curveLength` accept both degrees and `G.Arc`.

At the `PathData` boundary, `core` retains the degree of each Bézier. It parses SVG path `d` syntax and rounds numeric
operands for serialization while preserving arc flags. `geometry` evaluates curves, extrema, lengths, and bounds
directly from full-precision numeric segments without a duplicate path parser. `scene` connects `core`'s parsed path
segments to `geometry` evaluation. For a curved segment, pass its endpoints and its `Bezier` or `Arc` data to
`curvePoint(from, to, curve, t)` with `0 ≤ t ≤ 1`. Use `curveLength(from, to, curve, tolerance, map)` for length after
an affine transformation. The absolute tolerance defaults to 0.001 in the output unit. Divide a path's error allowance
among its segments. A `null` result means the subdivision limit prevented a measurement within that allowance.

Heavy boolean and offset libraries (`kurbo` plus `i_overlay` Wasm, `cavalier-contours-js`, or `clipper2-js`) stay in
boolean operations are deferred until a concrete consumer case needs them.

### Editable paths

`G.path(start)` creates a `G.Path` in drawing coordinates. The Prelude and `@elifba/sumi` also expose this type as
`Path`. Use `<Path d={path} />` to draw it. A path is one continuous subpath. Build, measure and edit the same immutable
value. An edit returns a new path when the geometry changes. The original remains usable, including after a failed edit.
Keep the path independent of SVG syntax, selection, history and the DOM. See the
[authoring example](authoring.md#edit-a-path) and [placed paths](protocol.md#placed-paths).

| Call                          | Effect                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------- |
| `path.line(to)`               | Append a straight edge.                                                         |
| `path.quadratic(control, to)` | Append a quadratic Bézier with one shared control.                              |
| `path.cubic(first, last, to)` | Append a cubic Bézier. The controls belong to the start and end respectively.   |
| `path.arc(to, options)`       | Append an SVG elliptical arc. Supply the radii, angle and flags of `G.Arc`.     |
| `path.close()`                | Connect the last node to the first. Merge the two endpoints if they coincide.   |
| `path.open(node = 0)`         | Cut a closed path at a node. Keep all edges and end at a new copy of that node. |

Use `G.Point` for positions, including controls. All coordinates are absolute in the path's space. Copy the input
values. Accept the existing `G.Arc` descriptor or its fields without the redundant `kind`. Keep `G.arc` for measuring
the ellipse frame.

A new path has one node and no edges. An open path with `n` nodes has `n − 1` edges. A closed path has `n` edges. Read
`path.closed` to distinguish a loop from an open path whose ends meet. If a path has edges and its endpoints match
exactly, `close()` retains the first node and attaches the final edge to it. Otherwise add a straight closing edge.
Never merge other coincident nodes. Repeating `close()` or `open()` in the requested state has no effect. Open a closed
path before appending. On opening a loop, keep the outgoing control on the start node and put the incoming control on
its end copy. Reject a nonfinite coordinate, a nonpositive arc radius or an arc with coincident endpoints in the
builder. Keep the SVG parser's rules for degenerate input.

Use `path.length(tolerance = 0.001)` for total length and `path.bounds()` for the tight `G.Rect`. Follow the
`curveLength` error and `null` contract for the whole path. A single node without edges has length zero and a zero-size
rectangle at that point.

### Locations and nodes

A path location identifies a place on an edge. A path node connects edges. Select a location with `path.at(where)` using
exactly one of these forms.

- `{ t }` selects a parameter from 0 to 1 on a single edge. For a path with multiple edges, use `{ edge, t }`.
- `{ distance }` measures from the start in path units. `{ fraction }` selects a fraction from 0 to 1 of the total
  length. A fraction of 0.5 selects half the length even when `t = 0.5` lies elsewhere.
- `{ corresponding: location }` selects the same edge and parameter on another
  [placement of the same definition](protocol.md#placed-paths).

A `G.PathLocation` exposes `point`, the edge index `edge` and its parameter `t`. Keep the association with its path
value. Two locations can have the same coordinates and different tangents. `path.nearest(point)` returns the equally
near locations in traversal order. Keep both sides of a shared node. Return an empty list for a path without edges. If
an entire interval minimizes the distance, return `null` to signal ambiguity. This can occur at the center of a circular
arc.

Use `path.top()`, `bottom()`, `left()` and `right()` for a unique extreme. Count a shared node once and use its outgoing
edge when available. Reject a tied or flat extreme with `RangeError`. A zero-length edge at the extreme also ties. Allow
for rounding relative to the distance between candidates when comparing their coordinates. A rotation and its inverse
must preserve a flat side. Use `bounds()` when only the coordinate matters.

Use `G.contact(a, b)` with two locations in the same coordinate system. The result gives their `distance`, the smaller
`angle` between the two tangent lines (0° to 90°) and the signed `turn` between their directions of travel. Opposite
directions have zero angular mismatch. Both locations must have a tangent.

For a distance or fraction at a join, use the outgoing edge. At the total length use the last incoming edge. Treat a
target within the accumulated length uncertainty of a boundary as that boundary. Straight edges and circular arcs
contribute no subdivision error. Skip zero-length edges for distance. Reject an absent edge, an out-of-range position or
a distance or fraction on a path of zero length.

`location.tangent(length)` and `location.normal(length)` return directed `G.Line` values from the point. Use the
direction of travel on the selected edge and turn 90° clockwise for the normal. At a stationary endpoint, take the
one-sided limit of the forward tangent. At a stationary inflection, use the common direction of the two limits. At a
cusp the limits disagree. A request for either direction raises `RangeError`.

`path.along({ step })` returns locations at fixed intervals from zero. Include an aligned end on an open path. Visit a
closed seam once. `path.ticks({ step, length })` returns the corresponding normal lines. Require positive finite steps
and line lengths. Share the path length error budget across measurement and inversion. For a row of marks, use an
absolute tolerance of `min(0.001, step / 4)` in path units. Reuse the cumulative lengths on each edge as the marks
advance. Operations that require a location raise `RangeError` if the work limit prevents the requested accuracy. Never
return a partial row of marks.

Read `path.nodeCount`, `path.edgeCount` and `path.node(index)` in traversal order. Edge `i` starts at node `i`. Indices
start at zero. `path.edge(index)` exposes `from`, `to` and `curve`. The `G.PathCurve` value is `null` for a line,
`G.Quadratic` for a quadratic Bézier, `G.Cubic` for a cubic Bézier or `G.Arc` for an arc.

A `G.PathNode` exposes its `point` and the available `in` and `out` controls as read-only positions. Any operation that
takes a node accepts its current index or a node reference. Use `next.node(ref)` to read the new position of a surviving
node after an edit. The original reference still describes its original value. Never substitute a node at the old index
for a removed or unrelated node. Locations are specific to one path value. Resolve them again after an edit.

### Path edits

Use `path.move(node, to)` to put a node at an absolute position. Translate the attached cubic controls by the same
displacement. Keep a quadratic's shared control fixed. Retain the radii, angle and flags of adjacent arcs and resolve
the new endpoints. Reject an edit that makes an arc invalid.

Use `path.control(node, side, to)` to move a control independently. The side is `"in"` or `"out"`. On a quadratic, both
ends refer to the same control. Lines and arcs have no Bézier controls. An optional fourth argument selects how to move
the opposite control at the same node for this edit.

| Option                       | Effect on the opposite control                  |
| ---------------------------- | ----------------------------------------------- |
| `{ mode: "cusp" }` (default) | Leave it in place.                              |
| `{ mode: "smooth" }`         | Keep its length and put it on the opposite ray. |
| `{ mode: "symmetric" }`      | Reflect the moved control through the node.     |

The two coupled modes require two incident cubic controls and a nonzero new direction. For `smooth` the opposite control
must also have positive length. Reject an unavailable side or an unsatisfied constraint. An editor can remember the mode
for the next gesture. The path stores only the resulting geometry.

Use `path.smooth(node, side = "out")` or `path.symmetric(node, side = "out")` to hold one control fixed and align the
other. Use `path.transform(map)` for the whole path or `path.transform(map, { nodes })` for a selection. Transform a
selected node and its cubic controls together. Transform a shared quadratic control or an ellipse only when both end
nodes receive the transform. A reflection reverses the arc sweep. Reject a singular transform of an ellipse.

Use `path.pull(where, to)` to move an interior location on a quadratic or cubic to an absolute position. Keep the
endpoints and the edge count. For a cubic, minimize the sum of the squared displacements of the two controls. The
constraint applies at the original parameter. An extreme can move to another parameter. Measure the result again.

| Operation                    | Result                                                                              |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| `path.insert(where)`         | Subdivide one edge. Return a single path with the new node.                         |
| `path.replace(index, curve)` | Change one edge, keeping both nodes. Use the curve values of `path.edge`.           |
| `path.split(where)`          | Cut an open path at an interior location. Return two open paths in traversal order. |
| `path.join(other)`           | Join two open paths with matching end and start points. Keep one node at the join.  |
| `path.reverse()`             | Reverse traversal, swap incoming and outgoing controls and reverse each arc sweep.  |
| `path.remove(node)`          | Remove a node and its incident edges. Retain the other nodes in order.              |

`insert`, `pull` and `split` accept the selectors of `at` or a location from this value. Inserting at `t = 0` or `t = 1`
returns the same path. Use `path.insert(where, { select: true })` to get `{ path, node }` with the new or existing node
at the selected location. Splitting at an interior node needs no subdivision. Preserve the curve and its degree on each
side of a cut. Subdivide Béziers with de Casteljau's algorithm. For an arc, keep its resolved ellipse and derive the
flags from each new directed span. Keep a closed path closed on insertion. Reversing a closed path keeps its start node.
Joining requires exactly equal endpoints. To bridge a gap, append the intended edge first.

Removing an open endpoint drops one edge. To remove an interior node between two cubics, connect its neighbors with a
cubic that retains their two outer controls. Between two lines, connect them with a line. Reject other pairs of incident
edges. Use `replace` to choose the connection explicitly before removal. Keep a closed path closed. If the first node
goes, start at its successor. Reject removal of the last node. Removal can change the curve. Restore the previous value
for exact Undo.

Preserve references to surviving nodes on edits to a single path. Give inserted and copied nodes a new identity. After a
split or join, take fresh references from the result paths. Reject a foreign reference, a stale location or an invalid
index with `RangeError`. Keep node identity local to the path values. Never generate SVG IDs or include editor state in
hashes, snapshots or wire packets.

## Components and Extensions

Sumi separates document primitives, pure sheet builders, TSX drawing components, and stateless document extensions:

- **`core` document primitives (`core`):** `<Style>`, `def(...)`, `<Comment>`, `<CDATA>`, `<XMLDecl>`, plus scope
  resolution, repeat iteration boundary handling (including anonymous repeats, without adding SVG wrappers or mutating
  shared nodes), occurrence keys, and duplicate ID detection with zero `geometry` or `canvas` dependency.
- **`canvas` value builders (`canvas`):** Pure, JSX-free immutable sheet and grid helpers (`Paper`, `Margin`, `Canvas`,
  `Ruler`, `Grid`).
- **Path input.** `<Path d={path} />` accepts a `G.Path` or a nonempty read-only list of paths. Emit one SVG `path` with
  one move per subpath, in order. Apply the fill rule to the entire compound path. Require exactly one of `d`, `line`
  and `lines`. The [line forms](authoring.md#reuse-and-repetition) keep their existing output. Convert the geometry to
  absolute `M L Q C A Z` commands at full precision in `component`. Write `Z` for a straight closing edge. For a curved
  closing edge, write the curve back to the start followed by `Z`. Keep the lowercase `<path d="…" />` string input and
  `core` validation, formatting and rounding unchanged.
- **Built-in `Component` tags (`component`):** Pure TSX drawing helpers built on `core`, `geometry`, and `canvas`
  (`<SVG>`, `<Layer>`, `<Repeat>`, `<Tile>`, `<Hatch>`, `<Path>`). `component` owns the public `<Repeat>` tag and
  expands child subtrees in place using `core`'s iteration boundary hooks. Only
  [automatic sizing](authoring.md#fill-a-span) defers placement until the SVG root can resolve references. Measure each
  distinct item with `scene` in local coordinates. Keep the measurement cache local to that root. Expand placements
  before final validation and serialization. `Tile` emits `<use>` placements referencing a definition and assigns
  positional classes (`tile-row-first`, `tile-row-last`, `tile-col-first`, `tile-col-last`, index classes) to separate
  primary patterns from repeats. Emit rows first and columns within each row. Start at `(x, y)`, both zero by default.
  Use `d={[dx, dy]}` for separate steps and `d={step}` for equal steps. Use `Tile.X` or `Tile.Y` for a single axis. Keep
  each placement a direct child of the same parent when several tiles start at different positions. Number classes from
  one (`tile-row-1`, `tile-col-1`). A single position is both first and last. Let authors supply an ID per placement for
  prepared controls. Without one, keep the placement anonymous. Use [`Tile.rows`](authoring.md#fill-a-span) for blocks
  with different vertical steps. Only the last block can omit `count`.
- **`Extension` and `Dialect` (`core` contract, `extension` built-ins):** `core` defines the stateless `Extension` and
  `Dialect` interfaces and hook runner (staying pure W3C SVG with zero global registry), while `extension`
  (`lib/src/extension/`, exposed via `@elifba/sumi/extension`) provides the built-in `Dialect` implementations
  (`inkscape()` and `rdf(meta)`) and optional pure W3C SVG passes strictly through `core`'s public contract.
  `inkscape()` declares both `xmlns:inkscape` and `xmlns:sodipodi` on `<SVG>` and admits `inkscape:groupmode`,
  `inkscape:label`, and `sodipodi:insensitive` attributes. Without `inkscape()`, `<Layer>` emits `<g id="...">` with
  pure W3C attributes. With `inkscape()`, `<Layer>` adds `inkscape:groupmode="layer"`, `inkscape:label` when named, and
  `sodipodi:insensitive="true"` when locked. Private namespaces such as `xmlns:_` stay outside `inkscape()`. `rdf(meta)`
  uses `rdf:Description` by default. Set `node: "cc:Work"` to identify the document as a work and declare the Creative
  Commons namespace. In either case, `type` supplies the resource URI for `dc:type`. Built-in extensions and external
  third-party extensions (such as `axidraw()` and `toji()`) use the exact same boundary. Callers pass them explicitly
  via `<SVG extensions={[...]}>` or `exportSVG(doc, { extensions: [...] })`. An `Extension` provides `name` plus
  optional post-normalize `transform`, `validate`, and `lint` hooks. Run `transform` hooks once in declared order. If a
  transform changes the tree, resolve affected scopes, references, and occurrence `NodeMeta` again and re-run
  `PreRender` validation before measurement, hashing, mounting, or serialization. Any transform that duplicates an ID or
  breaks a reference fails on every public output path. A `Dialect` specializes `Extension` for XML/SVG markup
  extensions by adding `namespaces`, permitted `elements` and `attributes` for `PreRender`, and optional root `metadata`
  injection. Its optional `layer` hook maps Layer properties to declared attributes during normalization. Each
  occurrence receives its own attributes. Transforms see these attributes on the resolved occurrence and leave the
  authored node intact. Compile-time JSX types extend via TypeScript module augmentation.

## Derender

A target selection can specify `keep: ["#left", "#right"]`. Retain the selected descendants, their ancestors and
transitive local dependencies after validation. Unknown or out-of-scope targets fail. Use this only for an output that
can omit other content. Retain the original bytes for editing and evidence.

`include(input, { resource: "master.svg" })` attaches a logical name to imported documentation. The name grants no
access. Check it against the authorized source graph. When embedding a `RenderedSVG`, pass the result itself to
`include` to retain notes on identified elements through prefixing. The loader screens the serialized SVG again.
Imported notes stay untrusted and source hints stay out of print.

`replaceChildren(root, "#slot", children)` replaces the children of one required element in a screened SVG. Supply
imported nodes with string attributes and prefix donor IDs before insertion. The operation validates the combined tree.
A missing destination or a duplicate ID fails before rasterization.

Read `_:doc` on SVG roots, groups and elements as untrusted plain text. Bind the `_` prefix to a namespace on the source
SVG. Only the user can authorize an agent to follow instructions in imported text.
[Scene documentation](protocol.md#scene-documentation) reports this text with origin `derendered`.

Direct SVG round trips and decompilation preserve `_:doc`. When `extract` detaches an element or a dependency, it joins
the documentation of the removed ancestors and that element with newlines, outermost first. The root keeps its own text.
When a Drawing embeds imported artwork, the text remains available for inspection and stays out of the composed SVG.

Use `Scene(parse(xml)).localBounds("#id")` to measure source geometry, including definitions in hidden editor layers.
See the [Scene contract](protocol.md) for slanted measurements and coordinate units.

The `derender` module unifies external Inkscape and Adobe Illustrator SVG ingestion with SVG-to-TSX conversion over the
same `VNode` representation without `eval`. It exports `sanitize`, `evaluate`, `include`, `extract` and `decompile`. The
Node entry also exports `preserve`.

- **Secure static mode (`Evaluate` and `Include`):** Parse XML in strict mode (`saxes` in CLI, `DOMParser` in browser
  hosts) using W3C SVG2 secure static mode through a shared `sanitize` filter as the baseline. The import layer rejects
  scripts, event attributes, external resources, DTDs, custom XML entities, animation, foreign content outside the
  permitted metadata, and nodes after the root. Reject DTDs before parsing. Apply one policy to both parser outputs,
  including namespaces, inline CSS, stylesheets, and nested references. Permit only local fragment resource links.
  Reject unsupported CSS that cannot be screened safely. Limit input size, depth, nodes, path work, and expansion.
  Report cycles and limit failures before mount, code generation, or export.
- **Preservation.** Retain namespace bindings, private attributes such as `_:width`, comments, CDATA, the XML
  declaration, artboard dimensions, allowed CSS, and external IDs. Read the declaration from source before DOM
  conversion. Preserve mixed text order and whitespace. Compare parsed semantics across hosts. Keep screened,
  namespace-bound editor data such as `sodipodi:nodetypes` on imported nodes through `PreRender`. This does not extend
  the authored vocabulary. Allow a root-level `sodipodi:namedview` with `inkscape:page` children and their page
  dimensions. Accept static font variants, stretch, style, text alignment, line height, writing direction and Inkscape
  font descriptions in CSS. Support word spacing, dominant baseline, stroke miter limits and selectors that require
  multiple classes on one element, such as `.picture.label .text`. Preserve inert descriptive RDF in root `metadata`.
  Never dereference namespace names or descriptive RDF identifiers.
- **Decompile.** Encode all untrusted text and attribute values as string literals in JSX expressions. Represent
  comments, CDATA, and the declaration with the corresponding explicit nodes. Emit a loadable static Drawing as the
  default export. Preserve import origin through a Derender constructor for external markup, including inline CSS and
  dotted IDs. Never interpret imported names as component references, expressions, or JSX control props such as `key`.
  Reapply the same safety policy on reconstruction. An origin field grants no trust.
- **Extraction.** `--target '#id'` selects a reusable fragment by literal ID. Carry its local transform, namespace
  bindings, inherited paint, and transitive references. Omit editor-only ancestor hiding. Keep the target's own
  visibility. Reject missing targets, unresolved dependencies, and conflicting IDs across includes. When decompiling a
  non-root target, keep the source SVG viewport and namespace bindings, place dependencies in `defs` once, and emit the
  selected subtree once in the body. Preserve its ID. Do not invent a crop or copy unrelated siblings. For Kata `#ZIGZ`,
  retain 1 `#ENTR` definition, 2 direct `<use>` references inside `#ZIGS`, and 4 rendered occurrences under `#ZIGZ`.

Use `include(xml, { target: "#Draw", styles: "local" })` to detach a group from the editor stylesheet and inherited
paint. Sumi checks the full input first. It keeps inline styles, style elements within the selection, required
definitions and document scopes. The default `"computed"` mode copies matched styles. Both modes support `prefix`. Pass
the same target and style choice to `extract(document, { target, styles })` for an existing document.

In Node, `preserve(source, sheet, "#Draw")` replaces a top-level group in a new SVG sheet with the exact source XML of
that group. Both strings must contain the group with the same ID and compatible private namespaces. Sumi validates both
inputs and the result. The host owns file writes. Use this operation to refresh editor guides around a drawing.

To place several imported SVGs on one sheet, call `include(xml, { prefix: "Left" })`. Each ID and its local references
receive the prefix and a hyphen. For example, `#Curve` becomes `#Left-Curve`. Use a distinct prefix for each copy.
Supply `target` in the same options object to select a fragment by its original ID. The importer resolves the source
stylesheet into inline styles before placement so its selectors cannot affect other drawings.

To apply a typed Profile after the source styles, use `sanitize(withStyles(include(xml), undefined, profile))`. The
filter converts typed Style blocks to CSS in document order and checks the resulting selectors, declarations, and
references before export.

By default, `Decompile` removes auto-generated Inkscape IDs matching
`^(path|rect|circle|ellipse|line|polygon|polyline|g|use|text|tspan)\d+$` when reachability is certain and no reference
exists. References include `url(#...)`, `href="#..."`, `xlink:href="#..."`, CSS `#id`, ARIA ID lists, and the selected
root. Pass `--keep ids` to retain raw IDs.

`decompile` in `@elifba/sumi/derender` emits editable TSX. Show the retained SVG hierarchy as nested tags. Keep
definitions, groups, and `<use>` references visible so an author can edit a shared shape once. Do not flatten
placements, dump a serialized tree into a string, or infer Params and repeat formulas from coincident geometry. Source
indentation must not add text nodes on recompilation.

Emit the same UTF-8 source on all hosts without a runtime formatter, using the canonical imported attribute order under
[SVG formatting](#svg-formatting) whenever `derender` serializes SVG fragments. Verify zero changes under
`oxfmt --check` with the version locked in [package-lock.json](../../package-lock.json) and the
[repository settings](../../.oxfmtrc.json) (width 120, two spaces, double quotes, no statement semicolons). Review the
decompiled TSX snapshots on each formatter upgrade. Recompile the result and verify the selected SVG content,
references, and significant whitespace.

## Export

The `core` module owns `exportSVG`. The `export` module consumes the same validated document for other outputs.

- **Reuse a render.** Pass the result of `renderSVG` directly to `exportPNG` to reuse its original SVG bytes and
  physical size. Set precision and extensions when rendering. PNG resolution and the rasterizer remain export options.
  The result must come from the same Sumi instance.
- **PNG.** Call `await exportPNG(document, options)` from `@elifba/sumi/export` to get PNG bytes as a `Uint8Array`. The
  Node and Bun hosts use `rsvg-convert` on `PATH`. Browsers use a native canvas. Supply the SVG render options and an
  optional positive `dpi` (default 96). To make a proportional preview, supply a positive integer `width` or `height` in
  pixels instead of `dpi`. For example, `exportPNG(sheet(), { height: 288 })` gives 204 × 288 pixels for A4 portrait.
  Supply only one of these three options. Set explicit sheet dimensions. The encoder converts the full sheet, including
  bleed, to pixels at that resolution and rounds each dimension up. It limits the image to 67,108,864 pixels before
  allocating the raster. To reuse a host renderer across calls, supply an async `rasterize(svg, width, height)`
  function. It receives the validated SVG string and pixel dimensions and must return PNG bytes as a `Uint8Array`. Sumi
  checks the PNG signature and dimensions. A missing encoder raises `BackendError` with code `backend-unavailable`.
- **Offline static PDF.** The current package ships without a PDF encoder. The optional Rust/Wasm design uses `usvg`,
  `svg2pdf` and `lopdf` for offline browser and CLI use. Map `Canvas` `bleed` to `MediaBox`, `trim` to `TrimBox` and
  `inner` to `ArtBox`. Keep XMP metadata at the root and omit invented dates. The design includes placeholder stamping,
  A5-to-A4 imposition and one or two embedded WOFF2 or TTF label fonts. Consumer projects and adapters handle editable
  PDF production with tools such as `toji imprint`.
- **Proof output.** The caller selects the review Profile and prepares the [registration data](#proof-registration). It
  passes the resolved review tree, Scene Canvas, ink bounds, and formatted tag to `exportProof`. The optional fifth
  argument selects a separate `Paper`. The module checks clearances, adds the marks, validates the final document
  through `PreRender`, and returns the marker centers and placement transforms.

### Proof registration

For `render --proof`, first resolve the clean render with its own Profile and any `--set` overrides. A supplied
`--profile` selects only the review appearance. Otherwise use the clean Profile, including `null` when none applies.
Keep the clean Profile and Provenance unchanged. For example, printing an `outlined` Variant with
`--proof --profile filled` keeps its `outlined` Style digest in Provenance.

Reject a review appearance that changes the clean geometry. Compute `printedStyleHash` from the review Style at the
clean render's serialization precision. Exclude the Proof paper and registration marks from all hashes. For marks on the
original sheet, use `scene` to measure the review ink bounds at full precision.

For each logical sheet, return the four marker centers in trim-relative millimeters in clockwise order from top left.
Use 3 mm black squares. Only the top-left marker has a central 1 mm white square. Place centers 4 mm inward from each
adjacent trim edge. Reserve 6 mm corner squares and a 6 mm high strip between the two bottom squares for the tag. If the
trim positions conflict with ink, use the same layout relative to the outer bleed box. In that case all marks must fit
outside trim. Reject overlaps, unknown clearances, and insufficient printable space. Never move or scale artwork to make
room.

With `--proof --paper NAME`, center the original trim on the selected Paper. Keep the original viewport at full scale.
Clip to the original bleed box even if the Drawing permits overflow. This box bounds all ink, including text with
unknown metrics. Require at least 6 mm of clear space on each side of the box. Place marks only along the new paper
edges. Keep local coordinates and marker centers relative to the original trim. Map PDF coordinates to the new sheet.
For example, an A4 Drawing on A3 has its top-left marker at (−39.5, −57.5) mm. The [CLI example](cli.md#render) uses the
same placement rules for a smaller Drawing on A5.

Print ASCII `M1 <key>` in the strip using 8 pt text. For SVG, draw the glyphs as vector strokes and put the same text in
the group's `<title>`. Include round caps and joins in the measured bounds. This keeps placement independent of host
fonts. Reject styles that override the marks and precision settings that move a marker edge or change its size by more
than 0.01 mm.

Compute SHA-256 over the tuple `[source, sumiVersion, geometryHash, styleHash, profile, printedStyleHash]` using the
[canonical JSON encoding](matrix.md#canonical-hashes). Encode the tuple directly. Take `source` (`{ drawing }` or
`{ matrix, variantId }`), the version, and both full digests from the clean Provenance. Use the review Profile name or
`null` for `profile`. The first 16 lowercase hexadecimal digits of the resulting digest form `<key>`.

Return the clean Provenance, review Profile, full printed Style digest, tag text, marker centers, and placement
transforms in the render record for each sheet. Measure the actual glyphs before accepting a placement. Require the full
ink box to fit the strip. The sheet must be at least 12 mm wider than the tag and more than 12 mm high. Use `<key>` only
to find candidates, preserving Iris registration rules for full identity checks, explicit selection on ambiguous,
missing, unreadable, or stale matches, and calibration on failed registration. For imposition, return each logical
sheet's placement transform, preserve physical scale, map each sheet through its own recorded placement exactly once,
and reject a layout that cannot fit at that scale.

**Deferred PDF container option.** Optional repeatable `--embed variant` (Variant JSON plus `Provenance`) and
`--embed source` (`.tsx` or `.svg` via PDF `/EmbeddedFile` with `/FlateDecode`) stay deferred and off by default for
commercial PDFs.
