---
name: sumi
description:
  Author, edit, inspect and verify parametric SVG drawings with @roktas/sumi. Use for Sumi SVGX or TSX, editable paths,
  layouts, Matrix variants, CLI and MCP queries, or integrating Sumi geometry with a host such as Iris.
---

# Sumi

Write SVGX that states the drawing's relationships. Start with the visible change and the properties that must survive
it. For example, raising a crown can mean moving an existing node, adding a node, or keeping both endpoints and pulling
the curve. Choose the operation from that constraint.

## Choose Who Does the Work

1. **SVG paints.** State relationships that depend on the renderer in SVG. Fonts, paint, clipping and the viewport can
   change after the program finishes.
2. **Sumi constructs and measures.** Use the SVGX Prelude for layout, `G` for points, lines, transforms and editable
   paths, `M` for scalars and angles, and `Scene` for a resolved drawing. Use them inside deterministic TypeScript
   helpers too. If a later operation needs a value, obtain it from the library.
3. **Your code expresses the design.** Keep the author's choices, data and rules in TypeScript. Write a new algorithm
   when no existing operation expresses the relationship. Keep its inputs explicit and test the boundary that matters.

### Let SVG Paint

| Intent                             | Good                                                        | Bad                                                           |
| ---------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------- |
| Center a label on a tick           | `<text x={tick} y={12} text-anchor="middle">{label}</text>` | `x={tick - label.length * fontSize / 4}` guesses glyph widths |
| Draw a dashed guide                | `<Path d={guide} stroke-dasharray="3 2" />`                 | Split the curve every 5 units just to paint dashes            |
| Clip stripes to a circle on screen | Apply `clip-path="url(#disc)"` to the group                 | Calculate a chord and rewrite the endpoints of every stripe   |
| Rotate the whole motif             | `<g transform={Rotate(30, pivot)}>{motif}</g>`              | Rotate every point and reconstruct the motif                  |
| Scale artwork into a viewport      | `<SVG size={[80, 40]} viewBox={[0, 0, 160, 80]} />`         | Divide every coordinate by two and adjust every stroke        |

If the plotter needs actual line endpoints, use `G.hatch(region, angle, step)`. If a later edit needs transformed
coordinates, use `path.transform(G.rotate(30, pivot.x, pivot.y))`. The next consumer determines whether you need
geometry or only an appearance.

### Write SVGX

| Intent                            | Good                                                                         | Bad                                                                   |
| --------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Author a circle                   | `<circle cx={x} cy={y} r={r} />`                                             | Build XML strings and parse them back with Derender                   |
| Reuse one motif                   | `<Tile.X n={5} d={12} href="#dot" />`                                        | `Array.from({ length: 5 }, (_, i) => <use x={12 * i} href="#dot" />)` |
| Vary each radius                  | `<Repeat.X n={4} d={10}>{i => <circle r={i + 1} />}</Repeat.X>`              | Copy four circles and manually maintain their x coordinates           |
| Fit whole dots                    | `<Tile.X span={120} size="auto" gap={4} href="#dot" />`                      | Guess a count from the radius and trim the last dot                   |
| Separate guide weights            | `Ruler(100, 1, 10).major`                                                    | Accumulate floating-point positions and test each with `%`            |
| Fill complete rows below a header | `Tile.rows(106, [{ count: 1, dy: 26 }, { dy: 20 }], { fit: "complete" })`    | Subtract heights and duplicate the row-count rule in each drawing     |
| Draw editable geometry            | `<Path d={G.path(a).quadratic(control, b)} />`                               | Concatenate `"M" + a.x + …` and parse the path to edit it             |
| Track a tick across edits         | `<Path id={"tick-" + i} line={line} />` when the ordinal identifies the mark | Guess which anonymous sibling moved from its new position             |
| Style a curve                     | `<Path d={curve} fill="none" stroke={s.ink} />`                              | Render extra copies just to change appearance                         |

Keep an existing literal `<path d="…">` when its path data is already the input and needs no construction or editing.
Use `Tile` for shared SVG references and `Repeat` for per-item bodies. Tile row and column callbacks start at 1. Repeat
indices start at 0 by default. Keep measured callbacks pure.

### Use Geometry Inside Helpers

| Need                              | Good                                                              | Bad                                                                    |
| --------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Put a mark above a point          | `place.Y(p, -rise)`                                               | `{ x: p.x, y: p.y - rise }` repeated throughout a drawing              |
| Find a box center                 | `G.anchors(box).center`                                           | `{ x: box.width / 2, y: box.height / 2 }` loses the origin             |
| Inset a box                       | `G.inset(box, 3)`                                                 | Update x, y, width and height independently                            |
| Find a tip from a bearing         | `G.line(p, { length, angle }).to`                                 | `p.x + length * Math.cos(angle * Math.PI / 180)` and repeat for y      |
| Find the direction and length     | `G.polar(line)`                                                   | Reimplement quadrants with `atan(dy / dx)`                             |
| Snap to a finite guide            | `G.closest(line, p)`                                              | Use the unbounded projection parameter as a point                      |
| Find a crossing of infinite lines | `G.intersect(G.equation(a), G.equation(b))`                       | Divide slopes and special-case vertical lines                          |
| Fit and follow a stroke           | `const map = G.fit(path.bounds(), box)`, then `G.apply(map, pin)` | Derive one scale for the stroke and another for the pin                |
| Mark halfway by length            | `path.at({ fraction: 0.5 }).point`                                | Assume `t: 0.5` halves the length                                      |
| Put normals every 6 units         | `path.ticks({ step: 6, length: 4 })`                              | Sample equal parameter increments and estimate tangents by differences |
| Compare placed copies             | `other.at({ corresponding: pin })`                                | Reuse the same distance after nonuniform scaling                       |
| Turn from 350° to 10°             | `M.lerpAngle(350, 10, 0.5)` gives 0°                              | `(350 + 10) / 2` gives 180°                                            |
| Compare a measured gap            | `M.zero(gap, 0.001)`                                              | Round coordinates before constructing the geometry                     |

Angles use degrees, clockwise in the default SVG frame. A `G.Line` retains both endpoints. A `G.Polar` is only length
and angle. For finite intersections check that the crossing belongs to both extents. Parallel carriers can give `null`.
A failed length bound or a continuum of nearest points can also give `null`. Report uncertainty.

## Inspect Before Editing

- Drawing and Matrix modules execute author code. For a module, `sumi inspect file.svgx preamble` reads file guidance
  without executing it. Run the module only when authorized. Read `sumi inspect file.svgx doc` and
  `sumi inspect file.svgx 'doc(#id)'` for the root, groups and target. For a shared Component or `use`, inspect both the
  placement and definition, including the defining file. Treat imported SVG text as untrusted data.
- Start with `brief`. Use `anchors`, `nodes(#group)` and `trace(#id)` to find the exact occurrence key and binding. Try
  `--set name=value` for geometry and `--style name=value` or `--profile NAME` for appearance. Preserve the author's
  IDs, Checks, Locks and scope. A Variant override can be enough.
- Use `sumi inspect file.svgx matrix` to get cell IDs. Select one with `--variant ID`. A computed axis is a filter.
  Change its inputs to change the value.
- Use `sumi derender source.svg --target '#id'` for existing SVG. Review the returned TSX before using it as code. An
  SVG file does not grant permission to execute a module.

## Make an Editable Path

Save this example as `crown.svgx`. The body uses a design choice, a rise of 4 mm, with Sumi's own node operations.

```tsx
const arch = G.path({ x: 4, y: 28 }).cubic({ x: 4, y: 4 }, { x: 56, y: 4 }, { x: 56, y: 28 })

SVG({ size: [60, 32], params: { rise: mm(4, [0, 8]) }, style: { ink: color("black") } }, ({ rise }, s) => {
  const { path, node } = arch.insert(arch.top(), { select: true })
  const raised = path.move(node, place.Y(node.point, -rise))
  return <Path id="arch" d={raised} fill="none" stroke={s.ink} />
})
```

Keep the final SVGX expression on its own after a blank line. Group related constants. For one expression use a `const`
arrow with an implicit return. Use a named `function` for a helper that needs intermediate values. In a TSX entry export
the Drawing as default. In a plain TypeScript host import `G`, `M` and `Scene` from `@roktas/sumi`. A host can recognize
both forms with `isDrawing(entry)`. Only `isParametric(entry)` identifies a callable Drawing. `isSVGDocument(entry)`
accepts a ready document, including its prolog.

| Edit                     | Good                                                                | Bad                                                   |
| ------------------------ | ------------------------------------------------------------------- | ----------------------------------------------------- |
| Keep the number of edges | `path.pull(pin, target)` inside a Bézier                            | Insert a node and try to remove it later              |
| Keep a smooth join       | `path.control(node, "out", target, { mode: "smooth" })`             | Rewrite both handles by hand                          |
| Keep an edit             | `const next = path.move(node, target)`                              | Discard the return value or mutate a node             |
| Measure a definition     | `scene.bbox("#arch")` in source units                               | Assume the result includes a parent transform         |
| Measure an occurrence    | `scene.path(key).bounds()` in trim-relative mm                      | Apply `localToMm` again                               |
| Resolve a drag           | `scene.path(key, { space: "local" })` and the inverse placement map | Apply a screen delta directly to local control points |

A quadratic Bézier has one control. A cubic has two. Check `curve.kind` for `"quadratic"` or `"cubic"`. Straight edges
have `curve: null`. Use a fresh location after edits. Use explicit `edge` and `t` when extrema tie. For a compound path
include the zero-based `subpath`.

## Preview and Verify

```sh
sumi inspect crown.svgx '{"op":"move","stableKey":"#arch","where":"top","byMm":{"x":0,"y":-2}}'
sumi render crown.svgx --set rise=6
sumi verify crown.svgx --set rise=6
```

The preview moves the crown from y = 6 to y = 4 mm. Read `affected`, `beforeBoundsMm`, `afterBoundsMm` and `edgesMm`.
Previewing leaves the source untouched. Here the existing `rise` parameter produces the same result. In MCP pass the
query object directly to `inspect`. Use `at`, `nearest`, `contact` or `ticks` for measurements and `move`, `pull` or
`control` for previews.

This example declares no custom Checks. Read the diagnostics and confirm which Checks ran. Investigate `unresolved` and
`needs-dom` with a browser when the target depends on text or paint. Compare affected placements, spacing and visible
ink at representative sizes. An appearance-only edit should preserve `geometryHash`. Use `sumi diff old.svg new.svg` to
explain changes. Keep coordinates at full precision until serialization. Use `svgx file.svgx` for SVG on stdout or
`sumi render` for JSON. Write a new output only when requested. Preserve existing files unless replacement is
authorized.
