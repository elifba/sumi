---
state: active
created: 2026-12-16
updated: 2026-12-24
---

# Sumi specification

Sumi is a public Zero-React TypeScript and TSX engine for deterministic 2D parametric vector graphics. The engine
(`lib/` and `cli/`) has no UI, HTTP server or embedded LLM logic. The [static site](site/README.md) in `doc/site/`
consumes the packed engine. The [Sumi skill](../etc/agents/skills/sumi/SKILL.md) in `etc/agents/skills/sumi/` links to
task-specific references and runnable examples. Distribute the complete directory under `skills/sumi/` in the package
and on the site. Editor adapters for [Neovim](../etc/editors/neovim/init.lua) and [VS Code](../etc/editors/vscode) are
in `etc/editors/`. The site generates `llms.txt` and `llms-full.txt` from the guides, API entries, skill and examples.
Keep its browser code and dependencies separate from the engine.

Read this overview for module boundaries and canonical vocabulary. Then read the specification owner for each subsystem.

| Document                       | Owns                                                                                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Dictionary](../DICT.md)       | Canonical terms and avoided synonyms across `sumi`                                                                                                  |
| [Authoring](spec/authoring.md) | Drawing API, from source files to SVG documents                                                                                                     |
| [Drawing](spec/drawing.md)     | TSX runtime, `VNode` tree, structural IDs, W3C standard, `Style`, `Canvas`, geometry, `Component`, `Extension`, `Dialect`, `Derender`, and `Export` |
| [Matrix](spec/matrix.md)       | Parametric `Drawing`, `Params` versus `Style` hashes, `Variant` portability, `Matrix` expansion models, `Axis`, and `Rule`                          |
| [Protocol](spec/protocol.md)   | `Scene` and `SceneSnapshot`, `Policy` and `Finding`, `Lock`, `SemanticDiff`, `Handle`, and `FeedbackPacket`                                         |
| [CLI](spec/cli.md)             | Command syntax, `svgx` shebang mode, `cli/` layout, JSON and JSON Lines output, exit codes, file writes, loaders, and MCP                           |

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

Give Sumi the geometry a vector editor needs. Keep the editor in Iris. A pen gesture in Iris, a line in a Drawing and a
request to an agent can all express the same change. Use the same deterministic operations for all three. Each operation
must also work without a browser.

> Raise the crown of this arch by 2 mm. Keep both ends of the curve fixed.

Find the crown on the [selected path](spec/protocol.md#placed-paths). In the rotated Dengo arch in Kata, the point
halfway along the outline lies on a straight edge. The crown lies inside a cubic Bézier. In one trial, moving the
selected point up by 2 mm raised the arch by 3.849 mm. Another point became the highest point. Measure the new crown and
both ends of the cubic before accepting the edit.

Give each operation one job. [Inserting a node](spec/drawing.md#path-edits) preserves the shape of the curve. Moving the
node changes that shape. Splitting an open path gives the author two pieces to draw separately. Let the next operation
use the location, node or path directly. At a crossing, preserve the selected branch. If several branches fit the
request, show the alternatives.

Measure each relation in its own units. In two joins in Kata’s Getty master, the smaller gap came with the larger angle.
Report the gap in millimeters and the angle between the tangent lines in degrees. If constraints conflict, show which
ones fail and leave the original Drawing intact.

Keep scalar calculations in [`M`](spec/drawing.md#math), constructions in
[`G`](spec/drawing.md#two-dimensional-geometry) and measurements of placed geometry in `Scene`. Iris owns selection,
previews and Undo. Before an edit to a shared definition, show every affected placement. If the author wants to change
only one copy, use an input local to that copy or explain why the edit is unavailable.

For routine work, aim for zero intermediate code. An agent can write code for a new construction. If an agent keeps
calculating control points, converting units or copying coordinates between calls, use that task to improve the API.
Start with a construction that a real Drawing needs. The test is whether the agent can request the change and show that
the result satisfies it.

## Library layout (`lib/`)

`lib/` mirrors `cli/` (`lib/src/` with `lib/test/`, alongside `cli/src/` with `cli/test/`). The `lib/src/` root holds
`index.ts`, `svg.ts` and the module directories below. The automatic JSX runtime modules live at
`lib/src/core/jsx/runtime.ts` and `lib/src/core/jsx/dev.ts`, and `package.json` `exports` maps `./jsx-runtime` and
`./jsx-dev-runtime` to them.

| Layer | Module      | Concern                                       | Responsibilities                                                                                                                                                                                                                                                                                                                                                                                                                                           | Dependency boundary                                                                  |
| ----- | ----------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 0     | `core`      | SVG document engine and strict codec          | Separate internal units for `VNode`, `NodeMeta`, `core/jsx/{runtime,dev}.ts`, W3C SVG tables and `JSX.IntrinsicElements`, `<Comment>`, `<CDATA>`, `<XMLDecl>`, scope and repeat boundaries, path `d` syntax parsing and rounding, typed `<Style />`, `geometric`, `def`, `normalize`, `PreRender` (`Validate` and `Lint`), `exportSVG`, stateless `Extension` and `Dialect` contract and hook runner, and isolated internal JSON `codec` (`core/codec.ts`) | Zero external dependencies and zero internal dependencies                            |
| 0     | `math`      | Scalar math                                   | Degrees, rounding, comparison, interpolation and grid steps                                                                                                                                                                                                                                                                                                                                                                                                | `core/decimal` only                                                                  |
| 0     | `geometry`  | 2D geometry                                   | Points, lines, vectors, transforms, [editable paths](spec/drawing.md#editable-paths), Bézier curves, `Sweep`, numeric segment evaluation (curves, extrema, lengths, bounds without duplicating path parsing), anchors, `inset`, `place`                                                                                                                                                                                                                    | `math` only                                                                          |
| 1     | `canvas`    | Physical sheet and coordinate space           | Pure, JSX-free `Paper`, `Margin`, `Canvas` (`inner`, `trim`, `bleed`, `origin`, `unit`, `scale`, `Canvas.fit` over a measured `Rect`), `Ruler`, `Grid`                                                                                                                                                                                                                                                                                                     | `math` and `geometry`                                                                |
| 1     | `derender`  | Untrusted external SVG ingestion              | Exported functions `sanitize`, `evaluate` (`Evaluate`), `include` (`Include`), `extract`, `decompile` (`Decompile`), and Node-only `preserve` over `saxes` in Node and `DOMParser` in browser                                                                                                                                                                                                                                                              | `core` (plus `saxes` in Node)                                                        |
| 1     | `extension` | Built-in SVG dialects and document passes     | Built-in `Dialect` implementations (`inkscape`, `rdf`) and optional pure SVG `Extension` passes built strictly on `core`'s public contract                                                                                                                                                                                                                                                                                                                 | `core` only (proves zero private backdoors into `core`)                              |
| 2     | `scene`     | Browserless physical measurement              | `Scene`, `SceneSnapshot` and schema decoder (`sumi.scene/1`), bridges parsed path segments to `geometry` evaluation, geometry and ink bounds (feeding `Canvas.fit`), resolved `<Handle />` positions and guides, 8 spatial predicates, `inventory`, static `inspect` queries (`brief`, `anchors`, `nodes`), canonical SHA-256 `hash` (`geometryHash`, `styleHash`)                                                                                         | `core`, `math`, `geometry`, and `canvas` (independent of `matrix`)                   |
| 3     | `component` | Built-in TSX drawing components               | Pure TSX drawing builders: `<SVG>`, `<Layer>`, `<Repeat>` (public tag and child expansion), `<Tile>`, `<Hatch>`, `<Path>`                                                                                                                                                                                                                                                                                                                                  | `core`, `math`, `geometry`, `canvas`, and `scene` for explicit automatic sizing      |
| 3     | `matrix`    | Parametric authoring, handles, and variations | `SVG(...)`, Param builders, `recoverSpacing`, `Profile`, minimum structural `Check`/`Finding`/`Policy` declaration types, `<Handle />` and `solveHandle`, `matrix(...)`, `Axis`, `Rule`, `exclude`, `Variant` (`sumi.variant/1` and `sumi.variant/2`) and replay, `Provenance`, `inspect INPUT matrix` data                                                                                                                                                | `core`, `math`, `geometry`, `canvas`, and `scene` (zero reverse import from `audit`) |
| 3     | `dom`       | Browser SVG mount and DOM measurement         | `mountVNode` (`WeakMap<SVGElement, NodeMeta>`), `enrichWithDOM` (`getBBox()` to document millimeters)                                                                                                                                                                                                                                                                                                                                                      | `core`, `scene`, and browser DOM (`tsconfig.dom.json`)                               |
| 3     | `export`    | Production artifact delivery                  | Caller-prepared `--proof` fiducials and fixed-length `M1` lookup tag, host PNG (`rsvg-convert` or `<canvas>`), [optional PDF design](spec/drawing.md#export)                                                                                                                                                                                                                                                                                               | `core`, `math`, `canvas`, and optional host or Wasm encoders                         |
| 4     | `audit`     | Verification, guards, and semantic comparison | Built-in `Policy` presets, `.extend(...)`, `Check` execution, whole-set `setFindings`, safe-patch validation, `Lock` (on caller-paired `SceneSnapshot` and `Provenance`), `SemanticDiff` (`sumi.diff/1`)                                                                                                                                                                                                                                                   | `core`, `math`, `scene`, and `matrix`                                                |
| 5     | `wire`      | Client-agent interaction wire payloads        | `FeedbackPacket` (`sumi.feedback/1`), `OverlayPacket` (`sumi.overlay/1`), `LiveAttention` (`sumi.attention/1`), importing and re-exporting lightweight schema decoders from `matrix`, `scene`, and `audit` without initializing renderers, solvers, or encoders                                                                                                                                                                                            | `core`, `matrix`, `scene`, and `audit` (zero internal engine module imports `wire`)  |

### Public package subpaths

CLI loaders, `bun --compile` hooks, Node 26+ hooks, and browser hosts (`iris`) share one public package export map:

- `@elifba/sumi`: Validated top-level authoring and render facade combining `core`, `math`, `geometry`, `canvas`,
  `component`, `scene`, and `matrix`. The facade, Prelude and `@elifba/sumi/scene` use the same
  `Scene(document, canvas?)` for measurement. The Prelude exposes `M` for [math](spec/drawing.md#math) and `G` for
  geometry. The facade re-exports parametric `SVG(...)` and `matrix(...)`, validated `exportSVG` and `createElement`,
  and composes `scene` measurement with `Canvas.fit` when fitting a `VNode` tree in one call. Both `@elifba/sumi/dom`
  and `@elifba/sumi/export` run the same resolution and `PreRender` validation pass before consuming a tree.
- `@elifba/sumi/jsx-runtime` and `@elifba/sumi/jsx-dev-runtime`: Automatic JSX runtimes (`lib/src/core/jsx/runtime.ts`
  and `lib/src/core/jsx/dev.ts`), `Fragment`, and the `JSX` namespace.
- `@elifba/sumi/register`: Use `node --import @elifba/sumi/register app.ts` in a trusted Node application to import
  local `.svgx` and `.tsx` modules with the [Prelude](spec/drawing.md#prelude). Each file can export named functions or
  components. SVGX also supports [short local imports and a final expression](spec/authoring.md#entry-files). Normal ESM
  caching applies. The registration lasts for the process.
- `@elifba/sumi/prelude`: Type declarations for [Drawing projects](spec/drawing.md#prelude). Hosts read the frozen
  `prelude` list from `@elifba/sumi` to resolve the same names at load time. The type declarations require explicit
  project selection.
- `@elifba/sumi/core`, `@elifba/sumi/math`, `@elifba/sumi/geometry`, `@elifba/sumi/canvas`, `@elifba/sumi/derender`,
  `@elifba/sumi/extension`, `@elifba/sumi/component`, `@elifba/sumi/scene`, `@elifba/sumi/matrix`,
  `@elifba/sumi/export`, `@elifba/sumi/audit`, and `@elifba/sumi/wire`: Direct headless subpaths with zero DOM types in
  their `.d.ts` declarations (`@elifba/sumi/derender` and `@elifba/sumi/export` route `"browser"` and `"default"`
  runtimes through conditional `exports`, while `@elifba/sumi/wire` re-exports lightweight schema decoders without
  initializing rendering, solving, or export engines).
- `@elifba/sumi/dom`: Browser-only `mountVNode` and `enrichWithDOM` entry keeping DOM types out of headless builds.

## Naming conventions

1. **Canonical vocabulary:** Use canonical domain terms from [Dictionary](../DICT.md) across code, module names, CLI
   flags, schemas, and docs. Reject avoided synonyms listed in `DICT.md`.
2. **Single-word files and directories (no hyphens or underscores):** Name all Sumi-owned directories and source, test,
   and documentation files with lowercase ASCII words (`[a-z0-9]+`, plus standard dot-separated suffixes such as `.ts`,
   `.test.ts`, `.d.ts`, `.md`). Never use hyphens (`-`) or underscores (`_`) in file or directory names. When a role
   splits by host or sub-concern, use nested single-word directories instead of compound filenames (for example,
   `core/jsx/runtime.ts`, `core/jsx/dev.ts`, `cli/src/loader/node.ts`, `cli/src/loader/bun.ts`, `export/png/node.ts`,
   `export/png/browser.ts`, `matrix/solver.ts`). Exceptions are external tool-mandated root files (`package-lock.json`,
   `.node-version`), standard uppercase package root files (`README.md`, `LICENSE`, `DICT.md`, `AGENTS.md`), SvelteKit
   route names under `doc/site/`, the agent entry `etc/agents/skills/sumi/SKILL.md`, and automatic JSX protocol keys in
   `package.json` `exports` (`./jsx-runtime`, `./jsx-dev-runtime`). Specification examples such as
   `parallel-pen.matrix.ts` and `laser-box.matrix.tsx` represent authored consumer paths outside Sumi's own source tree.
3. **Singular concern-based modules:** Name each library module with one short, singular word describing a single
   cohesive concern (`core`, `math`, `geometry`, `canvas`, `derender`, `extension`, `component`, `scene`, `matrix`,
   `dom`, `export`, `audit`, `wire`). Avoid generic catch-all names (`util`, `helpers`, `common`, `more`, `misc`) and
   avoid project-wide context (`svg`, `draw`, `vector`).
4. **W3C DOM acronym casing:** Keep true acronyms all-uppercase in PascalCase and non-leading camelCase identifiers
   (`<SVG>`, `<XMLDecl>`, `<CDATA>`, `exportSVG`, `enrichWithDOM`, `exportPNG`, `exportProof`), and all-lowercase when
   standalone (`dom/`, `rdf()`, `xmp()`, `svg`). Keep `Id` casing for `"identifier"` suffixes matching W3C DOM
   `getElementById` (`variantId`, `overlayId`, `questionId`). Treat units as words in identifiers. Use `mm` on its own
   and `Mm` in `pointMm`, `edgesMm` and `localToMm`. Name both the quantity and the unit, as in `beforeBoundsMm`.
5. **File names versus SVG IDs:** File naming rules govern repository paths only. Authored SVG structural `id` values
   inside drawings keep the separate [Drawing ID rules](spec/drawing.md#structural-ids-scope-and-stablekey) (`-` inside
   local IDs and `_` for scope boundaries).
6. **Single-word CLI commands and flags:** Name every CLI command and flag with one lowercase ASCII word (`[a-z0-9]+`).
   Use `--keep ids` for `derender` and `--format svg` for `render`. Omit hyphens and underscores inside the flag name
   and omit short aliases.
7. **Axis variants in the drawing API** use uppercase `.X` and `.Y` members of the operation. For example, name the
   horizontal and vertical variants of `Tile` as `Tile.X` and `Tile.Y`. Apply this rule to both TSX tags and function
   calls. Export only the family name and omit aliases such as `TileX` and `TileY`. Keep W3C names intact in SVG
   attributes and their values, including `transform="skewX(30)"`.

## Design decisions

The Phase 1 decisions remain in effect.

| Topic                                                                 | Owner document                                        | Status                        |
| --------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------- |
| Deterministic root hoisting order for `<Style>` and `def`             | [Drawing](spec/drawing.md#typed-style-and-hoisting)   | Settled                       |
| `Canvas`, `Paper`, and `Margin` contract                              | [Drawing](spec/drawing.md#canvas-paper-and-margin)    | Settled                       |
| Numeric rounding policy and SVG precision scope                       | [Drawing](spec/drawing.md#tsx-runtime-and-vnode-tree) | Settled                       |
| Initial 2D geometry MVP types and Wasm boolean deferral               | [Drawing](spec/drawing.md#two-dimensional-geometry)   | Settled (`Phase 2: booleans`) |
| Editable paths, node identity and Bézier controls                     | [Drawing](spec/drawing.md#editable-paths)             | Settled                       |
| Angle interpolation and evenly spaced values                          | [Math](spec/drawing.md#math)                          | Settled                       |
| Placed paths and read-only previews                                   | [Protocol](spec/protocol.md#placed-paths)             | Settled                       |
| TypeScript authoring API for `SVG(...)` and `matrix(...)`             | [Matrix](spec/matrix.md#authoring-api)                | Settled                       |
| Hybrid CLI runtime (`Node 26+` dev/npm plus `bun --compile` releases) | [CLI](spec/cli.md#runtime-layout-and-distribution)    | Settled                       |
