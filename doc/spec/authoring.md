---
state: active
created: 2026-12-20
updated: 2026-12-24
---

# Drawing authoring

Use the [Prelude](drawing.md#prelude) in Drawing files. See [Matrix](matrix.md#parametric-drawing-contract) for
variation and [CLI](cli.md#invocation-and-input-kinds) for running files.

The [examples](../examples) use the Prelude. Run `svgx doc/examples/fan.svgx` to print SVG. Use
`svgx doc/examples/copperplate.svgx --set slant=60 --style ink=navy --precision 6` to change the guide angle and frame
color. Use six decimal places when comparing with the Onyx showcase.

Open [Logos](../examples/logos.svgx) to measure a shape before repeating it. In [Arches](../examples/arches.svgx),
change the available height to [fit complete rows](#fill-a-span). To print a Drawing with registration marks,
[choose a separate Paper](cli.md#render) if the Drawing fills the sheet.

## Drawing documentation

Use `doc` for design intent that a reader cannot infer from coordinates. Put file-wide guidance in a named export. Use
the root for the whole Drawing and a group or element for a local constraint.

```tsx
export const doc = `@define pwidth Width of one part of a compound motif.`

<SVG size={60} doc="Keep all parts on the same baseline.">
  <g id="pair" doc="The two parts share a vertical edge.">
    <rect x={10} y={20} width={20} height={20} />
    <rect x={30} y={20} width={20} height={20} />
  </g>
</SVG>
```

Use a string literal or a template literal without substitutions for the file export. This lets
[`inspect`](cli.md#inspect) read it before a host runs the module. Each module has its own file scope. Put guidance for
all copies on the definition. Put guidance for one placement on its `<use>`. A `Tile` copies its `doc` to each generated
placement. For a `Repeat`, document the enclosing group or the repeated element.

The text is optional. A line of the form `@define name description` explains a local term. It does not declare a
parameter or enforce a rule. Use a `Check` or `Lock` for constraints that require enforcement. On `Tile`, `doc` also
accepts a `({ row, col }) => string | undefined` callback to attach guidance to individual placements. See
[Scene documentation](protocol.md#scene-documentation) and [SVG sources](drawing.md#derender).

## One SVG root

Start with a static document. Use ordinary SVG attributes on its children.

```svgx
<SVG size={100} origin="center">
  <circle r={40} />
</SVG>
```

The function form `SVG({ size: 100, origin: "center" }, () => <circle r={40} />)` produces the same document. The body
returns the children. `SVG` creates the root once. To make the radius editable, declare it in `params`.

```svgx
const circle = SVG(
  {
    size: 100,
    origin: "center",
    params: { radius: mm(40, [5, 50]) },
    style: { ink: color("navy") },
    profiles: { print: { ink: "black" } },
  },
  (p, s) => <circle r={p.radius} fill={s.ink} />,
)

circle
```

With `params`, the call returns an immutable, callable `Drawing`. Read its `params`, `profiles`, and `checks` without
evaluating the body. Call `circle()` for the default document or `circle({ radius: 25 }, { profile: "print" })` for a
specific one. `exportSVG(circle())` returns the SVG string. None of these calls writes to a file or stdout.

For a small body, destructure the arguments directly. `({ radius }, { ink }) => <circle r={radius} fill={ink} />` keeps
the same inferred types. Use `p` and `s` when the distinction between geometry and appearance helps the reader.

For document nodes before the root, pass `prolog` in the function options. Copperplate uses
`prolog: <XMLDecl standalone="no" />`. Accept an optional XML declaration followed by comments in
[document order](drawing.md#tsx-runtime-and-vnode-tree). Validate the complete document. Keep the prolog out of the root
attributes, children, Scene, and DOM mount.

The `@elifba/sumi` entry combines the static Component and the parametric factory. Keep `component` independent of
`matrix`. Register the returned function itself. Use the same identity check for the loader, Matrix collections, and
Handle solving. Never execute an arbitrary exported function to determine its type.

Use `isDrawing(entry)` from `@elifba/sumi` to recognize either form of a Drawing. Within that branch,
`isParametric(entry) ? entry() : entry` gives the document with default values. Use `isDocument(entry)` when the caller
accepts only an SVG document, including a document with a prolog. All three checks leave the body unevaluated. A Matrix
requires a separate `isMatrix` check and cell selection.

## Canvas and coordinates

Choose one source for the sheet dimensions. Reject conflicting sources.

| Input                                | Meaning                                       |
| ------------------------------------ | --------------------------------------------- |
| `size={100}` or `size={[160, 120]}`  | Square or width and height in the active unit |
| `width={160} height={120} unit="px"` | Explicit dimensions. The default unit is mm.  |
| `paper="a4"` or `paper={sheet}`      | Preset or custom Paper                        |
| `canvas={canvas}`                    | A complete Canvas with its own layout         |

Use the [Canvas rules](drawing.md#canvas-paper-and-margin) for `origin`, `margin`, `bleed`, and `scale`. By default the
bleed box sets the `viewBox`. An explicit `viewBox` accepts four numbers as a tuple or an SVG string. With no other
dimensions, use its width and height for the viewport. With `size={24} unit="px" viewBox="0 0 96 96"`, four drawing
units span one CSS pixel. Apply `preserveAspectRatio` consistently in SVG, Scene measurements, and PDF.

For a parametric sheet, evaluate `size: (p) => [p.cols * p.unit, p.rows * p.unit]` before the body. Both callbacks
receive the same typed values. The body can request `(p, s, { canvas, stroke, Handle })` and omit trailing arguments it
does not use. For example, a frame can use `inset(canvas.inner, p.frameWidth / 2)` and
`stroke-width={stroke.frameWidth}`. This binds the stroke to the length Param even if another field has the same value.
Only length fields appear on `stroke`. Use `geometric(expression)` for a computed width.

## Angles and measurements

[Arc](../examples/arc.svgx) combines [math](drawing.md#math) and [geometry](drawing.md#two-dimensional-geometry). Use
`M` for scalar values and `G` for points and transforms. Both namespaces use degrees.

```svgx
const angle = M.lerpAngle(350, 70, 0.5)
const ray = G.line({ x: 0, y: 0 }, { length: 20, angle })
const tip = G.snap(ray.to, 0.5)
```

To recover the center and angles from an SVG arc, use `const { center, start, span } = G.arc(from, to, route)` with the
endpoints and `G.Arc` descriptor from the example. `start` and `span` use degrees.

Keep the full precision until the design calls for a grid step or a fixed number of precision. Use `M.round(x, 2)` for a
numeric result and `x.toFixed(2)` for a label that must show two decimal places.

## Edit a path

The two arches share one [editable path](drawing.md#editable-paths). Only the second arch changes. Insert a node at the
highest point of the curve and raise it by two units. The controls move with the node, so the tangent stays horizontal.

```tsx
const left = { x: 5, y: 25 }
const right = { x: 25, y: 25 }
const arch = G.path(left).cubic({ x: 5, y: 5 }, { x: 25, y: 5 }, right)
const { path, node: crown } = arch.insert(arch.top(), { select: true })
const raised = path.move(crown, place.Y(crown.point, -2))

export default (
  <SVG size={[60, 30]}>
    <g fill="none" stroke="black">
      <Path d={arch} />
      <Path d={raised} transform={Translate.X(30)} />
    </g>
  </SVG>
)
```

In [Heart](../examples/heart.svgx), change Depth to reshape two quadratic Béziers. Each has one control. Try
[Bézier](../examples/bezier.svgx) to change the height and tick spacing of a cubic with two controls. Compare it with
[Bearings](../examples/bearings.svgx), which uses `M.steps` and `M.lerpAngle` for equal angular steps.

To turn the tangent without moving the node, move a control. For example,
`raised.control(crown, "out", tip, { mode: "smooth" })` points the outgoing control at `tip` and keeps the incoming
control on the same tangent. Use `symmetric` for equal lengths or omit the option to leave the incoming control in
place.

Use `insert` when the result must remain a single path. Use `const [rise, fall] = arch.split({ fraction: 0.5 })` to draw
the two parts with different styles. Use `<Path d={[outer, hole]} fill-rule="evenodd" />` to keep two closed contours in
one painted shape. The [independent line form](#reuse-and-repetition) draws each line separately.

## Editable inputs

Use `inputCheck(id, title, evaluate)` for a Check that needs only the resolved Params. Call
`check.evaluate(selection.params)` before drawing to report an issue early. Register the same Check in the Drawing for
normal verification. A direct Drawing call does not run its Checks. An early result cannot certify Scene or Matrix
Checks.

Pass an affine tuple from `G.fit`, `G.translate`, `G.rotate` or `G.scale` directly as `transform`, `patternTransform`,
or `gradientTransform`. The six finite coefficients produce a `matrix(...)` transform. Equivalent transform lists can
produce different SVG bytes. To edit the reflected geometry itself, use `raised.transform(G.scale(-1, 1, 15, 0))`. The
new path has its start on the right and its end on the left.

Declare each field once. Use its key for property access, diagnostics, CLI edits, and inspection. Preserve the builder's
kind and literal choices in the inferred types. Validate loaded inputs even when the host skips type checking.

| Declaration                         | Value in the body                                                         |
| ----------------------------------- | ------------------------------------------------------------------------- |
| `mm`, `cm`, `inch`, `pt`, `px`      | Length in Canvas units. `inch` uses SVG unit `in`.                        |
| `deg`, `rad`                        | Angle in clockwise degrees                                                |
| `int`, `num`, `bool`                | Integer, finite number, or boolean. Use `num(1.5)` for a scale factor.    |
| `ratio(16, 9)`, `percent(75)`       | Quotient of two numbers with a nonzero denominator, or `0.75`             |
| `choice("left", "center", "right")` | One of the declared values. The first is the default.                     |
| `paper("a4", "a5", "a6")`           | Selected Paper. The first is the default. Preserve custom sizes.          |
| `text("Title", [1, 32])`            | String with optional inclusive limits in grapheme clusters                |
| `point(50, 50)`                     | Point with editable coordinates. Use length builders for per-axis bounds. |

Use `choices("red", "blue")` for a multiple selection. The first item is selected by default. Preserve selection order
and reject duplicates. Use `numbers([1, 2])` for numeric lists, `vector(dx, dy)` for displacements, `size(w, h)` for
dimensions, `rect(x, y, w, h)` for rectangles, `margin(5, 10)` for CSS sides and `range(low, high)` for two editable
endpoints. Save compound values as arrays in argument order. Use `font("serif")` for font selection. In
`mm(40, [5, 50])`, the pair limits one value. An interval supplies both endpoints to the body. Font selection affects
geometry. Check text length separately from physical fit. A fit Check that lacks font metrics reports `needs-dom`.

Validate defaults, bounds, steps, and CLI overrides in the declared unit. Preserve the declared values and units for
inspection and Variant replay. Convert once for the callbacks. Keep drawing scale separate. At 1:50 on a millimeter
sheet, 10 drawing units print at 0.2 mm. Use `canvas.toUnit` for a length measured on paper when the Canvas sets the
viewBox. An independent `viewBox` maps those coordinates to the viewport after unit conversion. For example, `px(4)`
supplies 4 on a pixel Canvas. With a 24 px square viewport and a 96-unit square `viewBox`, this prints as 1 CSS pixel.
With `preserveAspectRatio="none"` and a 24 × 48 px viewport, the same length spans 1 pixel on x and 2 pixels on y.

## Named Style

Declare appearance fields in `style`. For example,
`style: { ink: color("navy"), weight: mm(0.5), opacity: percent(75) }` gives the body typed, opaque references in `s`.
Use `s.ink` for `fill`, `stroke` or `stop-color`. Accept CSS color names and hexadecimal colors with or without `#`.
Reject unknown names. Equivalent colors produce the same `styleHash`.

Use `StyleRefs<typeof style>` from `@elifba/sumi` to pass a set of Style references to a Component.
[Orb](../examples/orb.svgx) uses a Profile to change the colors of a radial gradient. Run
`svgx doc/examples/orb.svgx --profile dark` to see the result.

Restrict references to compatible appearance properties, including those in `<Style>` rules. Keep editable Style values
out of coordinate math and protect geometric strokes. Resolve references before attaching Canvas metadata. Changing only
a Style value or Profile must preserve `geometryHash`.

Use `--set radius=25` for Params and repeatable `--style ink=navy` for named Style edits. Apply defaults, the selected
Profile, saved Variant overrides, then explicit edits in that order. A direct call accepts the same edits, for example
`circle({}, { profile: "print", style: { ink: "navy" } })`. Preserve named edits in `style` and selector overrides in
`rules` inside [`sumi.variant/1`](matrix.md#variant-and-provenance).

### One rule for a set of fields

When the field names match [Style properties](drawing.md#typed-style-and-hoisting), pass `s` directly as a rule.

```svgx
SVG(
  {
    size: 20,
    params: { side: mm(15, [1, 19]) },
    style: { fill: color("#dbeafe"), stroke: color("navy"), strokeWidth: mm(0.4), visible: bool(true) },
  },
  ({ side }, s) => (
    <>
      <Style rules={{ ".panel": s }} />
      <rect class="panel" x={0.5} y={0.5} width={side} height={side} />
    </>
  ),
)
```

Each field remains independently editable. Use `fillOpacity` and `strokeOpacity` for separate paint opacities. Omitted
fields add no declarations. Apply the same type, cascade, and geometric width checks as for an explicit rule. If a field
has a drawing-specific name such as `ink`, bind it explicitly with `{ stroke: s.ink }`.

## Reuse and repetition

Reuse an immutable subtree directly. With `const dot = <circle id="./disc" r={4} />`, placing `{dot}` in groups named
`left` and `right` gives `left_disc` and `right_disc`. Each occurrence has its own metadata. No copy operation is
needed. Use a local function for differences between shapes. For example, Fan can pass `blade` to
`opacities.map(blade)`.

Use `def` to put a reusable element in the root `defs`. [Clover](../examples/clover.svgx) and
[Tulips](../examples/tulips.svgx) each define one leaf. The four `use` elements rotate that leaf about the origin.

For related scales, share the positions. [Ruler](../examples/ruler.svgx) exports `marks`.
[Protractor](../examples/protractor.svgx) uses those positions as angles and keeps the labels upright.

For independent lines with common attributes, give `Path` either one `line` or a list of `lines`. `Grid` keeps major
lines inside its minor set and keeps outer border lines inside both sets. To avoid duplicate strokes under a frame,
filter coincident major lines from `grid.minor`, drop the outer border from `grid.major`, and clip the interior guides
inside the frame.

```svgx
const major = new Set([...grid.major.horizontal, ...grid.major.vertical])

<Layer id="Squares">
  <Path lines={grid.minor.horizontal.filter((line) => !major.has(line))} class="rule minor horizontal" />
  <Path lines={grid.minor.vertical.filter((line) => !major.has(line))} class="rule minor vertical" />
  <Path lines={grid.major.horizontal.slice(1, -1)} class="rule major horizontal" />
  <Path lines={grid.major.vertical.slice(1, -1)} class="rule major vertical" />
</Layer>
```

Emit one independent `path` per line in input order, exactly as with `lines.map`. An empty list emits nothing. Reject a
shared `id` on the list form. Use individual `Path` calls when each line needs an ID or different attributes.

Use `Tile` when several placements refer to one definition. In Meter, the first seven columns are lit. Use the same
pitch for the placements and the total span.

```svgx
const count = 10
const lit = 7

const width = 10
const margin = 5

const pitch = width + 2
const span = width + (count - 1) * pitch + 2 * margin

<SVG size={[span, 30]} unit="px">
  <rect x={2} y={2} width={span - 4} height={26} rx={4} fill="none" stroke="#666" />
  <Tile.X def="led" n={count} x={margin} d={pitch} fill-opacity={({ col }) => (col <= lit ? 1 : 0.3)}>
    <rect y={5} width={width} height={20} rx={3} fill="green" />
  </Tile.X>
</SVG>
```

Supply either `def` with children or `href` to an existing definition. Emit an inline definition once in `defs`. Keep
each `use` a direct child of the parent. Preserve the [placement classes and IDs](drawing.md#components-and-extensions).
Placement callbacks see one-based rows and columns. Omit placement IDs unless the author supplies them.

Use `Repeat` for independent subtrees. `<Repeat n={n}>{item}</Repeat>` passes a zero-based index by default.
`<Repeat nx={cols} ny={rows}>{cell}</Repeat>` passes zero-based column and row indices, visiting each column from top to
bottom. The callback controls the geometry. For automatic spacing along one axis, use `Repeat.X` or `Repeat.Y` with `n`
and `d`. Each iteration has a translated group so child transforms stay intact.

Follow the [axis rule](../spec.md#naming-conventions). `Tile.X` advances horizontally and `Tile.Y` vertically. For a
grid, `<Tile nx={10} ny={5} d={5} href="#dot" />` uses equal spacing. Use `d={[dx, dy]}` for separate steps.

### Measure a definition

The Prelude supplies `Scene` and the geometry namespace `G`. You can use `Scene` as both a function and a type, as in
`const scene: Scene = Scene(logo())`.

[Logo](../examples/logo.svgx) exports a Parametric Drawing, the `Logo` Component and its palette.
[Logos](../examples/logos.svgx) measures the source curve and places copies with a different stroke width.

```svgx
import logo, { Logo, palette } from "logo"

const pitch = Scene(logo()).size("#curve").height + 5

SVG(
  { size: [4 * pitch, 2 * pitch + 5], unit: "px", params: {}, ...palette },
  (_, s) => (
    <Tile def="logo" nx={4} ny={2} x={5} y={5} d={pitch}>
      <Logo weight={2} {...s} />
    </Tile>
  ),
)
```

The curve is 60 source units high. Its height excludes the stroke. The step is 65 units on both axes. The full example
uses the one-based column and row to select an opacity for each diagonal.

Use [`scene.localSize`](protocol.md#spatial-predicates-and-physical-inventory) for the extents. Use `scene.localBounds`
when you also need the position. [Arch](../examples/arch.svgx) leans 15 degrees from vertical.
`scene.localSize("#arch", { slant: 15, precision: 3 })` measures between parallel sides at that slant. The result is 12
units wide and 18 high. The height is the vertical distance between the horizontal edges.

### Fill a span

Use `Tile.rows(height, blocks)` for consecutive blocks with different vertical steps. Supply a positive step `dy` and a
positive integer `count`. Omit `count` on the last block to fill the remaining span. The result gives the original
`block`, its start `y`, and the number `ny` of rows that start at or before the lower edge. Skip placement when `ny` is
zero. Each fixed block reserves its full requested height. Apply a clip to trim shapes at the boundary.

Use `Tile.rows(height, blocks, { fit: "complete" })` to count only complete steps. A step that ends at the lower edge
fits. A step that crosses that edge or starts there does not fit. For example,
`Tile.rows(240, [{ dy: 18 }], { fit: "complete" })` gives 13 rows. Compare `ny` with each explicit `block.count` to find
the first incomplete block.

[Arches](../examples/arches.svgx) reserves one 26 mm step for the model. The remaining rows use a 20 mm step. At 106 mm,
the second block starts at `y = 26` and contains four rows. Try both sides of the first boundary.

```sh
svgx doc/examples/arches.svgx --set span=45
svgx doc/examples/arches.svgx --set span=46
```

At 45 mm only the model fits. At 46 mm the first practice row fits exactly. For a regular grid, use `grid.rows` and
`grid.row.height` directly as in [Copperplate](../examples/copperplate.svgx).

After rendering, `tileIndices(parent, "row")` and `tileIndices(parent, "col")` report unique one-based indices in
placement order across direct Tile children of a PreRender occurrence. The indices stay in memory.

For `Tile.X`, `Tile.Y`, `Repeat.X` and `Repeat.Y`, supply a positive `span` in local coordinates to set the available
length. The span starts at the first placement origin. The component does not clip the result.

| Inputs                | Placement                                                                     |
| --------------------- | ----------------------------------------------------------------------------- |
| `n`, `d`              | Place `n` items at step `d`.                                                  |
| `span`, `d`           | Place `ceil(span / d)` items. The last item can extend past the edge.         |
| `span`, `size`, `d`   | Fit whole slots of length `size` at step `d`. The slots can overlap.          |
| `span`, `size`, `gap` | Leave a nonnegative gap between whole slots.                                  |
| `span`, `size`, `n`   | Distribute `n` whole slots from edge to edge. Reject a count that cannot fit. |

A numeric `size` reserves space from each origin. It does not scale or measure the artwork. If no whole slot fits at a
given step or gap, the result is empty. With a size, `align` can be `"start"` (default), `"center"`, `"end"` or
`"between"`. The last option distributes the remaining space between slots and leaves a single slot at the start.

For grids, replace `nx` with `width`, `ny` with `height`, or both. Each span uses its own positive step. With `d`,
`Repeat` translates each cell. Without `d`, the callback positions the cells.

```svgx
<Tile width={180} ny={8} d={[29.734, 30]} href="#arch" />
<Tile.X span={180} size={20} gap={4} align="center" href="#led" />
```

Use `size="auto"` to measure the geometry along the selected axis. Sumi aligns the leading edge of each shape with the
start of its slot. A circle with radius 5 and center at zero starts with its center at 5 on that axis. Stroke width does
not change the result. For a numeric size, position the artwork inside the slot yourself.

```svgx
<Tile.X span={180} size="auto" gap={4} def="dot">
  <circle r={5} />
</Tile.X>
```

Sumi measures a fixed child or a referenced motif once per SVG. For a `Repeat` callback, it measures each candidate in
order. With a step or gap, it stops at the first item that does not fit. The callback also runs for that item. With `n`,
it distributes the space left after all items between them. The callback must be pure. A measured callback can produce
up to 100,000 candidates. Use a numeric size for text, a zero extent, or geometry that needs a browser. Use document IDs
for references to other elements during measurement.

## Placement and transforms

Choose the origin where the parts meet. In Gear, `<SVG size={100} unit="px" origin="center">` puts the hub at `(0, 0)`.
Write `<circle r={30} mask="url(#hole)" />` and rotate the teeth about the origin. Keep the mask on each part. Applying
it once to the group changes the edge of the hole.

For a pivot away from the sheet center, translate the group once. In Fan, each blade rotates about its own local origin.
The pin shares that origin.

```svgx
const opacities = [0.25, 0.42, 0.6, 0.78, 1]
const middle = (opacities.length - 1) / 2
const spread = 20

function blade(opacity: number, index: number) {
  const angle = (index - middle) * spread
  return <rect x={-16} y={-78} width={32} height={84} rx={6} fill-opacity={opacity} transform={Rotate(angle)} />
}

<SVG size={[160, 120]} unit="px" fill="purple" stroke="white" stroke-width={1.5}>
  <g transform={Translate(80, 96)}>
    {opacities.map(blade)}
    <circle r={4} fill="white" stroke="none" />
  </g>
</SVG>
```

Use `place.X(point, dx)` and `place.Y(point, dy)` for signed offsets. Points from Sumi also support `center.left(20)`,
`right`, `up`, and `down`. Each operation returns a new point. Continue to accept plain `{ x, y }` inputs and keep the
serialized coordinates free of methods.

Use `transform={Align(from, to)}` to translate by `to - from`. A rectangle contributes its center, including its origin.
For two rectangles at the origin, `Align(inner, outer)` moves a 44 × 44 square by (38, 38) inside a 120 × 120 square. To
align corners, use `Align(anchors(inner).topLeft, anchors(outer).topLeft)`.

Compose immutable `Translate`, `Rotate`, `Scale`, `Flip.X`, `Flip.Y`, `Skew.X`, and `Skew.Y` transforms. Use
`Rotate(angle, pivot)` for rotation about a point. Preserve call order in the SVG list. `Translate.X(10).Rotate(90)`
emits `translate(10 0) rotate(90)` and maps (2, 0) to (10, 2). Reversing the calls gives (0, 12). Native SVG transform
strings remain valid.

## Entry files

Use `.svgx` for a Drawing or a shared Component. The file contains executable TypeScript with JSX. The loader supplies
the [Prelude](drawing.md#prelude) and uses the last top-level expression as the default export. An explicit default
export takes precedence. A module with only named exports can supply Components to other files.

Use a relative import such as `import xml from "./master.svg"` to read a local SVG as UTF-8 text. The Node and Bun
loaders include the original bytes in the source fingerprint. They never execute the SVG. Pass the text to `include`
from `@elifba/sumi/derender` to select artwork.

In `dots.svgx`, define a Component.

```svgx
export const Dots = () => (
  <Repeat.X n={3} d={20}>
    <circle r={4} />
  </Repeat.X>
)
```

In `row.svgx`, import the Component by the name of the sibling module.

```svgx
import { Dots } from "dots"

<SVG size={60} origin={[-10, -30]}>
  <Dots />
</SVG>
```

In SVGX and extensionless scripts, `"dots"`, `"./dots"` and `"./dots.svgx"` refer to the same file. Use `"parts/dots"`
for a subdirectory or `"../dots"` for the parent directory. The loader looks for a `.svgx` file relative to the
importing file first. If the file does not exist, normal module resolution applies. Use `node:` for built-in modules.
Scoped packages such as `@elifba/sumi` and package imports that start with `#` keep their usual meaning. In `.ts` and
`.tsx` files, use standard module paths.

Run `svgx row.svgx` to print the SVG or `svgx row.svgx --save` to create `row.svg`. The loader evaluates the final
expression once. A final JSX element or fragment can start on a new line after a declaration. The loader separates the
expression if TypeScript would otherwise reject the boundary. Put each declaration on its own line.

Use `export default` in standard `.tsx` files. For an executable file without an extension, start with
`#!/usr/bin/env svgx`. See [the CLI](cli.md#svgx) for output options. Only run code from trusted sources.

## Editor tools

Use [the TypeScript configuration](drawing.md#prelude) in a trusted workspace. Sumi supplies the content mapper for
TypeScript 7.1 and later. The mapper gives the compiler a virtual TSX module and maps diagnostics back to the original
file. It does not evaluate the Drawing. The editor must have permission to run the mapper.

Install Oxfmt and Oxlint in the project. The [example project](../examples/tsconfig.json) and the root package scripts
show the local setup. After `npm run setup` and `npm run build`, use `npm run format`, `npm run format:check`, and
`npm run lint`. In a consumer project with a standard npm layout, use these commands.

```sh
node node_modules/@elifba/sumi/cli/tools.js format src
node node_modules/@elifba/sumi/cli/tools.js format --check src
node node_modules/@elifba/sumi/cli/tools.js lint src
```

The tools accept SVGX files or directories. With `--stdin`, supply one file name and send its text to stdin. The
formatter writes the result to stdout. The formatter uses Oxfmt with a TSX file name and removes the leading semicolon
on a final JSX expression when the boundary is safe. It preserves explicit imports and exports. Oxlint reads temporary
TSX files in the system temporary directory. The adapter passes the project’s `.oxlintrc.json` when it is present.
Diagnostics refer to the original SVGX files.

### Neovim

Use Neovim 0.11 or later with the TSX parser. Load the [Neovim adapter](../../etc/editors/neovim/init.lua) at startup.
Pass the absolute path of each trusted project to the returned function. For example, in the Sumi checkout use the
following configuration with your local path.

```lua
local root = vim.fn.expand("~/src/sumi")
local setup = dofile(root .. "/etc/editors/neovim/init.lua")
setup(root)
```

The adapter starts the TypeScript language server for SVGX. Use `:SvgxFormat` or `<leader>cf` for Oxfmt and `:SvgxLint`
for Oxlint. The adapter runs lint on open and after a save. Set `vim.g.autoformat = false` to turn off formatting on
save.

### VS Code

Install the [TypeScript 7 extension](https://marketplace.visualstudio.com/items?itemName=typescriptteam.native-preview)
and enable `js/ts.experimental.useTsgo`. Open a trusted project with the [SVGX extension](../../etc/editors/vscode).
From this checkout, run `code --extensionDevelopmentPath="$PWD/etc/editors/vscode" .`. Permit the Sumi content mapper
when VS Code requests access. The extension selects TypeScript React syntax for SVGX and runs Oxlint on open and save.
Use **Format Document With** and select **Sumi SVGX** to format the current file.
