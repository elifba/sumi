---
state: active
created: 2026-12-20
updated: 2026-12-20
---

# Drawing authoring

This is the accepted design for the next authoring API. The Phase 2 package still implements the examples in
[Drawing](drawing.md#authoring-in-tsx), [Matrix](matrix.md#parametric-drawing-contract), and
[CLI](cli.md#invocation-and-input-kinds). The examples below use the [Prelude](drawing.md#prelude).

## One SVG root

Start with a static document. Use ordinary SVG attributes on its children.

```tsx
export default (
  <SVG size={100} origin="center">
    <circle r={40} />
  </SVG>
)
```

The function form `SVG({ size: 100, origin: "center" }, () => <circle r={40} />)` produces the same document. The body
returns the children. `SVG` creates the root once. To make the radius editable, declare it in `params`.

```tsx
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

export default circle
```

With `params`, the call returns an immutable, callable `Drawing`. Read its `params`, `profiles`, and `checks` without
evaluating the body. Call `circle()` for the default document or `circle({ radius: 25 }, { profile: "print" })` for a
specific one. `exportSVG(circle())` returns the SVG string. None of these calls writes to a file or stdout.

The `moyo` entry combines the static Component and the parametric factory. Keep `component` independent of `matrix`.
Register the returned function itself. Use the same identity check for the loader, Matrix collections, and Handle
solving. Never execute an arbitrary exported function to determine its type.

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

## Editable inputs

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

Support multiple selections, lists, vectors, sizes, rectangles, margins in CSS order, and intervals with two editable
endpoints. In `mm(40, [5, 50])`, the pair limits one value. An interval supplies both endpoints to the body. Font
selection affects geometry. Check text length separately from physical fit. A fit Check that lacks font metrics reports
`needs-dom`.

Validate defaults, bounds, steps, and CLI overrides in the declared unit. Preserve the declared values and units for
inspection and Variant replay. Convert once for the callbacks. Keep drawing scale separate. At 1:50 on a millimeter
sheet, 10 drawing units print at 0.2 mm. Use `canvas.toUnit` for a length measured on paper.

## Named Style

Declare appearance fields in `style`. For example,
`style: { ink: color("navy"), weight: mm(0.5), opacity: percent(75) }` gives the body typed, opaque references in `s`.
Use `s.ink` for both `fill` and `stroke`. Accept CSS color names and hexadecimal colors with or without `#`. Reject
unknown names. Equivalent colors produce the same `styleHash`.

Restrict references to compatible appearance properties, including those in `<Style>` rules. Keep editable Style values
out of coordinate math and protect geometric strokes. Resolve references before attaching Canvas metadata. Changing only
a Style value or Profile must preserve `geometryHash`.

Use `--set radius=25` for Params and repeatable `--style ink=navy` for named Style edits. Apply defaults, the selected
Profile, saved Variant overrides, then explicit edits in that order. A direct call accepts the same edits, for example
`circle({}, { profile: "print", style: { ink: "navy" } })`. Preserve the selector rules in
[`moyo.variant/1`](matrix.md#variant-and-provenance). Its `style` field cannot carry arbitrary named fields.

## Reuse and repetition

Reuse an immutable subtree directly. With `const dot = <circle id="./disc" r={4} />`, placing `{dot}` in groups named
`left` and `right` gives `left_disc` and `right_disc`. Each occurrence has its own metadata. No copy operation is
needed. Use a local function for differences between shapes. For example, Fan can pass `blade` to
`opacities.map(blade)`.

Use `Tile` when several placements refer to one definition. In Meter, the first seven columns are lit.

```tsx
<Tile.X def="led" n={10} x={5} d={12} fill-opacity={({ col }) => (col <= 7 ? 1 : 0.3)}>
  <rect y={5} width={10} height={20} rx={3} fill="green" />
</Tile.X>
```

Supply either `def` with children or `href` to an existing definition. Emit an inline definition once in `defs`. Keep
each `use` a direct child of the parent. Preserve the [placement classes and IDs](drawing.md#components-and-extensions).
Placement callbacks see one-based rows and columns. Omit placement IDs unless the author supplies them.

Use `Repeat` for independent subtrees. `<Repeat n={n}>{item}</Repeat>` passes a zero-based index by default.
`<Repeat nx={cols} ny={rows}>{cell}</Repeat>` passes zero-based column and row indices. The callback controls the
geometry. For automatic spacing along one axis, use `Repeat.X` or `Repeat.Y` with `n` and `d`.

Follow the [axis rule](../spec.md#naming-conventions). `Tile.X` advances horizontally and `Tile.Y` vertically. For a
grid, `<Tile nx={10} ny={5} d={5} href="#dot" />` uses equal spacing. Use `d={[dx, dy]}` for separate steps.

## Placement and transforms

Use `place.X(point, dx)` and `place.Y(point, dy)` for signed offsets. Points from Moyo also support `center.left(20)`,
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

Use `export default` in a `.tsx` Drawing. Keep shared modules and Matrix files on the standard module path. In an
[extensionless Moyo script](cli.md#invocation-and-input-kinds), an explicit default export takes precedence. Otherwise
the last top-level expression supplies the Drawing.

```tsx
#!/usr/bin/env -S moyo run
<SVG size={100} origin="center">
  <circle r={40} />
</SVG>
```

After a declaration such as `const radius = 40`, a leading `<` can continue the preceding expression. A blank line does
not end it. Use `export default <SVG ...>` or end the script with a call such as
`SVG({ size: 100, origin: "center" }, () => <circle r={radius} />)`.

Apply this rule only to the entry file, consistently across Drawing commands. Identify the final expression in the TSX
syntax tree before the compiler can discard unused JSX. Evaluate it once and preserve source positions and fingerprints.
Keep Prelude resolution and local shadowing identical to typed modules. Reserve `.moyo` for future consideration. `run`
writes SVG to stdout unless `--save` or `--output` selects a file. `render` keeps its machine output.
