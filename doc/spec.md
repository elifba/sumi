---
state: active
created: 2026-12-16
updated: 2026-12-26
---

# Sumi specification

Sumi is a public Zero-React TypeScript and TSX engine for deterministic 2D parametric vector graphics. The engine
(`lib/` and `cli/`) has no UI, HTTP server, or embedded LLM logic. The [static site](site/README.md) in `doc/site/`
consumes the packed engine. The [Sumi skill](../etc/agents/skills/sumi/SKILL.md) in `etc/agents/skills/sumi/` links to
task-specific references and runnable examples. Distribute the complete directory under `skills/sumi/` in the package
and on the site. Editor adapters for [Neovim](../etc/editors/neovim/init.lua) and [VS Code](../etc/editors/vscode) are
in `etc/editors/`. The site generates `llms.txt` and `llms-full.txt` from the guides, API entries, skill, and examples.
Keep its browser code and dependencies separate from the engine.

Read this overview for module boundaries and canonical vocabulary. Then read the specification owner for each subsystem.

| Document                       | Owns                                                                                                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Dictionary](../DICT.md)       | Canonical terms and per-term avoided synonyms across `sumi`                                                                                               |
| [Authoring](spec/authoring.md) | Drawing API, from source files to SVG documents                                                                                                           |
| [Drawing](spec/drawing.md)     | TSX runtime, `VNode` tree, structural IDs, W3C standard, `Style`, `Canvas`, math, geometry, `Component`, `Extension`, `Dialect`, `Derender`, and `Export` |
| [Matrix](spec/matrix.md)       | Parametric `Drawing`, `Params` versus `Style` hashes, `Variant`, `Matrix`, `Axis`, and `Rule`                                                             |
| [Protocol](spec/protocol.md)   | `Scene` and `SceneSnapshot`, `Policy` and `Finding`, `Lock`, `SemanticDiff`, `Handle`, and `FeedbackPacket`                                               |
| [CLI](spec/cli.md)             | Command syntax, `svgx` shebang mode, `cli/` layout, JSON and JSON Lines output, exit codes, file writes, loaders, and MCP                                 |

## Core design boundaries

1. **Zero-React 1:1 W3C SVG:** A custom `jsx-runtime` compiles TSX tags directly to plain `VNode` structures without
   React DOM or Fiber. SVG attributes keep their W3C spelling (`stroke-width`, `viewBox`). A `Dialect` can add
   namespaced attributes such as `inkscape:label`.
2. **Zero pollution:** `exportSVG(vnode)` writes pure W3C SVG with zero synthetic node IDs and zero `data-sumi-*`
   markers. Browser inspectors map DOM elements to per-occurrence `NodeMeta` in memory through
   `WeakMap<SVGElement, NodeMeta>`.
3. **Geometry and appearance.** Adjustable inputs to coordinate math belong in `Params`. Authored
   [font and text positioning rules](spec/drawing.md#typed-style-and-hoisting) also affect `geometryHash`. Editable
   `Style` overrides and `Profile` switches affect only `styleHash`.
4. **Pure engine versus companion workbench:** Sumi runs identically in Node CLI and browser hosts without UI
   dependencies. Interactive editors, `Draft` or `Review` layers, agent bridge hosting, and hardware `Device` adapters
   live in the companion `iris` workbench.
5. **Input trust.** The host authorizes executable `Drawing`, `Matrix`, and `Policy` modules and their dependencies. The
   same rule applies to code from Git. External SVG always enters through `Derender`. A saved `Variant` cannot authorize
   its own source.
6. **Readable source.** Authors can write and edit a [Drawing in SVGX or TSX](spec/authoring.md#entry-files) directly.
   Keep the construction visible, from named dimensions to the layers and repeated shapes they control.
7. **Canonical formatting.** Sumi emits deterministic, human-readable SVG, CSS, TSX, and JSON. The library owns
   [SVG and typed CSS](spec/drawing.md#svg-formatting) in `core` and [decompiled TSX](spec/drawing.md#derender) in
   `derender`. Hosts pass these artifacts through unchanged. Use `oxfmt` for development and verification only.

## Geometry manifesto

Give Sumi the geometry a vector editor needs. Keep the editor in Iris. A pen gesture in Iris, a line in a Drawing, and a
request to an agent can all express the same change. Use the same deterministic operations for all three. Each operation
must also work without a browser.

> Raise the crown of this arch by 2 mm. Keep both ends of the curve fixed.

Find the crown on the [selected path](spec/protocol.md#placed-paths). In the rotated Dengo arch in Kata, the point
halfway along the outline lies on a straight edge. The crown lies inside a cubic Bézier. In one trial, moving the
selected point up by 2 mm raised the arch by 3.849 mm. Another point became the highest point. Measure the new crown and
both ends of the cubic before accepting the edit.

Give each operation one job. [Inserting a node](spec/drawing.md#path-edits) preserves the shape of the curve. Moving the
node changes that shape. Splitting an open path gives the author two pieces to draw separately. Let the next operation
use the location, node, or path directly. At a crossing, preserve the selected branch. If several branches fit the
request, show the alternatives.

Measure each relation in its own units. In two joins in Kata's Getty master, the smaller gap came with the larger angle.
Report the gap in millimeters and the angle between the tangent lines in degrees. If constraints conflict, show which
ones fail and leave the original Drawing intact.

Keep scalar calculations in [`M`](spec/drawing.md#math), constructions in
[`G`](spec/drawing.md#two-dimensional-geometry), and measurements of placed geometry in `Scene`. Iris owns selection,
previews, and Undo. Before an edit to a shared definition, show every affected placement. If the author wants to change
only one copy, use an input local to that copy or explain why the edit is unavailable.

For routine work, aim for zero intermediate code. An agent can write code for a new construction. If an agent keeps
calculating control points, converting units, or copying coordinates between calls, use that task to improve the API.
Start with a construction that a real Drawing needs. The test is whether the agent can request the change and show that
the result satisfies it.

## Library layout (`lib/`)

`lib/` mirrors `cli/` (`lib/src/` with `lib/test/`, alongside `cli/src/` with `cli/test/`). The `lib/src/` root holds
only `index.ts` and the 13 layer directories below. Build and packaging scripts live in `script/` (`setup.ts`,
`pack.ts`, `prelude.ts`). The automatic JSX runtime modules live at `lib/src/core/jsx/runtime.ts` and
`lib/src/core/jsx/dev.ts`, and `package.json` `exports` maps `./jsx-runtime` and `./jsx-dev-runtime` to them.

| Layer | Module      | Concern                                       | Responsibilities                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Dependency boundary                                                                  |
| ----- | ----------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 0     | `core`      | SVG document engine and strict codec          | `VNode`, `NodeMeta`, `SourceLocation` (`{ file, line, column }`), `core/jsx/{runtime,dev}.ts`, W3C SVG tables and `JSX.IntrinsicElements`, `<Comment>`, `<CDATA>`, `<XMLDecl>`, scope and repeat boundaries, path `d` syntax parsing and rounding, typed `<Style />`, `StyleRules`, `PaintRules`, `geometric`, `def`, `slot.ts`, `normalize`, `PreRender`, `exportSVG`, stateless `Extension` and `Dialect` contract, and shared strict JSON `codec` (`core/codec.ts`) | Zero external dependencies and zero internal dependencies                            |
| 0     | `math`      | Scalar math                                   | Degrees, rounding, comparison, interpolation, `turn` with optional period, and grid steps                                                                                                                                                                                                                                                                                                                                                                              | `core/decimal` only                                                                  |
| 0     | `geometry`  | 2D geometry                                   | Points, lines, `vec`, transforms, [editable paths](spec/drawing.md#editable-paths), Bézier curves, `sweep`, numeric segment evaluation, anchors, `inset`, `place`, `UnknownWidthError`                                                                                                                                                                                                                                                                                 | `math` only                                                                          |
| 1     | `canvas`    | Physical sheet and coordinate space           | Pure, JSX-free `Paper`, `Margin`, `Canvas` (`inner`, `trim`, `bleed`, `origin`, `unit`, `scale`, `Canvas.fit`), `coordinates.ts`, `Ruler`, `Grid`                                                                                                                                                                                                                                                                                                                      | `math` and `geometry`                                                                |
| 1     | `derender`  | Untrusted external SVG ingestion              | `sanitize`, `parse`, `include`, `extract`, `replaceChildren`, `scopedStyle`, `decompile`, `<Imported>`, `Raw`, and Node-only `preserve` over `saxes` in Node and `DOMParser` in browser                                                                                                                                                                                                                                                                                | `core` (plus `saxes` in Node)                                                        |
| 1     | `extension` | Built-in SVG dialects and document passes     | Built-in `Dialect` implementations (`inkscape`, `rdf`) and optional pure SVG `Extension` passes built strictly on `core`'s public contract                                                                                                                                                                                                                                                                                                                             | `core` only                                                                          |
| 2     | `scene`     | Browserless physical measurement              | `Scene`, `canvasOf`, `HostViewport`, `SceneSnapshot` (`sumi.scene/1`), `bounds.ts`, `canvas.ts`, `shape.ts`, `gap.ts`, `paint.ts`, lazy full-tree measurement, `localBounds`, `localSize`, resolved `<Handle />` positions and guides, 8 spatial predicates, `inventory`, canonical SHA-256 `hash` (`geometryHash`, `styleHash`)                                                                                                                                       | `core`, `math`, `geometry`, and `canvas` (independent of `matrix`)                   |
| 3     | `component` | Built-in TSX drawing components               | Pure TSX drawing builders: `<SVG>`, `<Layer>`, `<Repeat>`, `<Tile>`, `tileIndices`, `<Hatch>`, `<Path>`, `layout.ts`                                                                                                                                                                                                                                                                                                                                                   | `core`, `math`, `geometry`, `canvas`, and `scene` for explicit automatic sizing      |
| 3     | `matrix`    | Parametric authoring, handles, and variations | Unified `SVG(...)` (`drawing.ts`), Param builders, `style.ts` (`StyleSchema`, `StyleRefs`, `StyleEdits`, `color`, `resolveStyle`), `recoverSpacing`, `Profile`, `Check`/`Finding`/`Policy` types, `handle/{index,solve,vary}.ts`, `matrix(...)`, `Axis`, `Rule`, `exclude`, single `Variant` (`sumi.variant/1` with `style` and `rules`), `Provenance`                                                                                                                 | `core`, `math`, `geometry`, `canvas`, and `scene` (zero reverse import from `audit`) |
| 3     | `dom`       | Browser SVG mount and DOM measurement         | `mountSVG` (`WeakMap<SVGElement, NodeMeta>`), `enrichWithDOM` (`getBBox()` to document millimeters)                                                                                                                                                                                                                                                                                                                                                                    | `core`, `scene`, and browser DOM (`tsconfig.dom.json`)                               |
| 3     | `export`    | Production artifact delivery                  | `export/{node,browser,png,proof,tag}.ts`, `BackendUnavailableError`, caller-prepared `--proof` fiducials and `M1` lookup tag, host PNG (`rsvg-convert` or `<canvas>`), optional PDF design                                                                                                                                                                                                                                                                             | `core`, `math`, `canvas`, and optional host or Wasm encoders                         |
| 4     | `audit`     | Verification, guards, and semantic comparison | `audit/check/{index,schema}.ts`, `audit/diff/{index,motion,schema}.ts`, built-in `Policy` presets, `.extend(...)`, `Check` execution, `setFindings`, safe-patch validation, `Lock`, `MissingBaselineError`, `SemanticDiff` (`sumi.diff/1`)                                                                                                                                                                                                                             | `core`, `math`, `scene`, and `matrix`                                                |
| 5     | `wire`      | Client-agent interaction wire payloads        | `FeedbackPacket` (`sumi.feedback/1`), `OverlayPacket` (`sumi.overlay/1`), `LiveAttention` (`sumi.attention/1`), re-exporting lightweight schema decoders from `matrix`, `scene`, and `audit`                                                                                                                                                                                                                                                                           | `core`, `matrix`, `scene`, and `audit` (zero internal engine module imports `wire`)  |

### Public package subpaths

CLI loaders, `bun --compile` hooks, Node 26+ hooks, and browser hosts (`iris`) share one public package export map:

- `@elifba/sumi`: Validated top-level authoring and render facade combining `core`, `math`, `geometry`, `canvas`,
  `component`, `scene`, and `matrix`. It exports `M` for [math](spec/drawing.md#math), `G` for geometry, Prelude layout
  helpers (`place`, `inset`, `anchors`), unified `SVG(...)`, `matrix(...)`, `Drawing` (`Document | ParametricDrawing`),
  `provenanceDigests`, `tileIndices`, validated `exportSVG`, `createElement`, and `fitCanvas`.
- `@elifba/sumi/jsx-runtime` and `@elifba/sumi/jsx-dev-runtime`: Automatic JSX runtimes (`lib/src/core/jsx/runtime.ts`
  and `lib/src/core/jsx/dev.ts`), `Fragment`, and the `JSX` namespace.
- `@elifba/sumi/register`: `node --import @elifba/sumi/register app.ts` imports local `.svgx` and `.tsx` modules with
  the [Prelude](spec/drawing.md#prelude).
- `@elifba/sumi/prelude`: Type declarations for [Drawing projects](spec/drawing.md#prelude). Hosts read the frozen
  `prelude` list from `@elifba/sumi` to resolve the same names at load time.
- `@elifba/sumi/core`, `@elifba/sumi/math`, `@elifba/sumi/geometry`, `@elifba/sumi/canvas`, `@elifba/sumi/derender`,
  `@elifba/sumi/extension`, `@elifba/sumi/component`, `@elifba/sumi/scene`, `@elifba/sumi/matrix`,
  `@elifba/sumi/export`, `@elifba/sumi/audit`, and `@elifba/sumi/wire`: Direct headless subpaths with zero DOM types in
  their `.d.ts` declarations (`@elifba/sumi/derender` and `@elifba/sumi/export` route `"browser"` and `"default"`
  runtimes through conditional `exports`).
- `@elifba/sumi/dom`: Browser-only `mountSVG` and `enrichWithDOM` entry keeping DOM types out of headless builds.

## Naming conventions

1. **Canonical vocabulary:** Use canonical domain terms from [Dictionary](../DICT.md) across code, module names, CLI
   flags, schemas, and docs. Follow each term's scoped `_Avoid_` list in `DICT.md`.
2. **Single-word files and directories (no hyphens or underscores):** Name all Sumi-owned directories and source, test,
   and documentation files with lowercase ASCII words (`[a-z0-9]+`, plus standard dot-separated suffixes such as `.ts`,
   `.test.ts`, `.d.ts`, `.md`). Never use hyphens (`-`) or underscores (`_`) in file or directory names. Split variants
   into nested single-word directories (for example, `core/jsx/{runtime,dev}.ts`, `cli/src/loader/{node,bun}.ts`,
   `cli/src/svgx/{index,mapper,tools}.ts`, `cli/src/command/inspect/{index,preamble,trial}.ts`,
   `lib/src/export/{node,browser,png,proof,tag}.ts`, and `lib/src/matrix/handle/{index,solve,vary}.ts`). Exceptions are
   external tool root files (`package-lock.json`, `.node-version`), standard uppercase package root files (`README.md`,
   `LICENSE`, `DICT.md`, `AGENTS.md`), SvelteKit route names under `doc/site/`, the agent entry
   `etc/agents/skills/sumi/SKILL.md`, and `./jsx-runtime` / `./jsx-dev-runtime` in `package.json` `exports`.
3. **Singular concern-based modules:** Name each library module or subsystem with one short, singular word describing a
   single cohesive concern (`core`, `math`, `geometry`, `canvas`, `derender`, `extension`, `component`, `scene`,
   `matrix`, `dom`, `export`, `audit`, `wire`). Avoid generic catch-all names (`util`, `helpers`, `common`, `more`,
   `misc`) and avoid project-wide context (`svg`, `draw`, `vector`) in module or subsystem names. W3C SVG tags and
   domain primitives keep their standard names (`<SVG>`, `SVG(...)`, `vector(...)`).
4. **W3C DOM acronym casing, units, and bounds:** Keep true acronyms all-uppercase in PascalCase and non-leading
   camelCase identifiers (`<SVG>`, `<XMLDecl>`, `<CDATA>`, `exportSVG`, `enrichWithDOM`, `exportPNG`, `exportProof`),
   and all-lowercase when standalone (`dom/`, `rdf()`, `svg`). Keep `Id` casing for `"identifier"` suffixes matching W3C
   DOM `getElementById` (`variantId`, `overlayId`, `questionId`). Use `bounds` (`geometryBounds`, `strokeBounds`,
   `inkBounds`, `localBounds`, `beforeBounds`, `afterBounds`, `boundsKind`) rather than `bbox`; keep W3C DOM's
   `getBBox()` only for the browser API call. Physical measurement and protocol payloads declare `unit: "mm"` (with
   degrees for angles) at the packet or space root and omit per-field `*Mm`/`*Deg` suffixes. Keep unit suffixes only at
   genuine mixed-unit boundaries (`localToMm`, `mmToLocal`, `mmToPDF`, `pdfToMm`,
   `recoverSpacing({ spanPx, spanMm, centersPx })`, `underlay.pairs[{ sourcePx, targetMm }]`,
   `FeedbackPacket.canvas.authoredUnit`, and `Scene.localBounds`/`Scene.localSize`).
5. **All-lowercase Param builders and Prelude helpers:** Name every Param builder and Prelude helper function as one
   all-lowercase ASCII word (`mm`, `cm`, `inch`, `pt`, `px`, `deg`, `rad`, `int`, `num`, `numbers`, `percent`, `bool`,
   `choice`, `choices`, `paper`, `text`, `font`, `point`, `vector`, `size`, `rect`, `ratio`, `range`, `margin`, `place`,
   `inset`, `anchors`). Use singular/plural pairs (`choice`/`choices`, `num`/`numbers`) instead of camelCase compounds.
6. **Transform builders and axis variants:** Keep transform builders PascalCase (`Translate`, `Rotate`, `Scale`, `Flip`,
   `Skew`, `Align`) so they stand out cleanly beside `G.translate`/`G.rotate`/`G.scale`. Use uppercase `.X` and `.Y`
   members for axis variants across transform builders and Components (`Tile.X`, `Tile.Y`, `Repeat.X`, `Repeat.Y`,
   `Flip.X(pivot?)`, `Flip.Y(pivot?)`). Export only the family name and omit aliases such as `TileX` and `TileY`.
7. **File names versus SVG IDs:** File naming rules govern repository paths only. Authored SVG structural `id` values
   inside drawings keep the separate [Drawing ID rules](spec/drawing.md#structural-ids-scope-and-stablekey) (`-` inside
   local IDs and `_` for scope boundaries).
8. **Single-word CLI commands and flags:** Name every CLI command and flag with one lowercase ASCII word (`[a-z0-9]+`).
   Use `--keep ids` for `derender` and `--format svg` for `render`. Omit hyphens and underscores inside the flag name
   and omit short aliases.

## Design decisions

| Topic                                                                 | Owner document                                        | Status  |
| --------------------------------------------------------------------- | ----------------------------------------------------- | ------- |
| Deterministic root hoisting order for `<Style>` and `def`             | [Drawing](spec/drawing.md#typed-style-and-hoisting)   | Settled |
| `Canvas`, `Paper`, and `Margin` contract                              | [Drawing](spec/drawing.md#canvas-paper-and-margin)    | Settled |
| Numeric rounding policy and SVG precision scope                       | [Drawing](spec/drawing.md#tsx-runtime-and-vnode-tree) | Settled |
| 2D geometry types and optional future boolean operations              | [Drawing](spec/drawing.md#two-dimensional-geometry)   | Settled |
| Editable paths, node identity, and Bézier controls                    | [Drawing](spec/drawing.md#editable-paths)             | Settled |
| Angle interpolation and evenly spaced values                          | [Math](spec/drawing.md#math)                          | Settled |
| Placed paths and read-only previews                                   | [Protocol](spec/protocol.md#placed-paths)             | Settled |
| Unified `SVG(...)` and `matrix(...)` authoring API                    | [Matrix](spec/matrix.md#authoring-api)                | Settled |
| Hybrid CLI runtime (`Node 26+` dev/npm plus `bun --compile` releases) | [CLI](spec/cli.md#runtime-layout-and-distribution)    | Settled |
