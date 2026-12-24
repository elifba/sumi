# SVGX and SVG

Start with the author's inputs. If changing a number in a Drawing can express the request, use the number. If the
renderer already knows the answer, preserve the SVG relationship.

## Let SVG paint

| Intent                        | Good                                                                      | Bad                                                               |
| ----------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Draw a circle                 | `<circle cx={x} cy={y} r={r} />`                                          | Build XML strings and parse them with Derender                    |
| Center a changing label       | `<text x={tick} y={12} text-anchor="middle">{label}</text>`               | Adjust x for the number of characters                             |
| Draw dashes                   | `<Path d={guide} stroke-dasharray="3 2" />`                               | Split the curve every 5 units just to paint dashes                |
| Clip stripes inside a disc    | `<g clip-path="url(#disc)">{stripes}</g>`                                 | Compute the two ends of every visible stripe for a screen preview |
| Scale artwork into a viewport | `<SVG size={[80, 40]} viewBox={[0, 0, 160, 80]} />`                       | Halve every coordinate and edit stroke widths manually            |
| Paint a curve                 | `<Path d={curve} fill="none" stroke={s.ink} />`                           | Duplicate the curve for every color                               |
| Keep a label on a bend        | `<textPath href="#bend" startOffset="50%">North</textPath>` inside `text` | Position and rotate each glyph separately                         |

The next consumer matters. For a plotter that needs individual line endpoints, request `G.hatch(region, angle, step)`.
For an edit that needs transformed coordinates, use `path.transform(G.rotate(30, pivot.x, pivot.y))`. Keep a literal
`<path d="…">` when its path data is already the input and needs no construction or editing.

## Choose a Drawing

For a fixed image, finish an SVGX file with one `<SVG>`. Use a callable Drawing when the author needs inputs. This
example reserves a structural radius and an appearance-only ink.

```tsx
const center = 20

SVG({ size: 40, params: { radius: mm(8, [2, 18]) }, style: { ink: color("purple") } }, ({ radius }, s) => (
  <circle id="dot" cx={center} cy={center} r={radius} fill={s.ink} />
))
```

- In SVGX, group related constants and leave a blank line before the final expression. In TSX, export the Drawing as
  default. Use a `const` arrow with an implicit return for a single expression. Give a multistep helper a named
  `function`. Keep reusable Components pure.
- Give an SVG one size source. The default unit is mm. Use the body's third argument for `canvas.inner` and `stroke`.
  When a length Param sets frame weight and inset, use `stroke-width={stroke.frameWidth}` with
  `inset(canvas.inner, p.frameWidth / 2)`. Use `geometric(value)` for a computed geometric stroke width.
- If a value enters coordinate math, put it in Params. For ink, use Style. For named appearances, use a Profile.
  Changing only ink should preserve `geometryHash`. Check legibility separately.
- A TypeScript host can import `G`, `M`, `Scene` and `exportSVG` from `@roktas/sumi`. Test `isDrawing(entry)` first,
  then use `isParametric(entry) ? entry() : entry` for the default document. `isSVGDocument` accepts a ready document
  with its optional prolog. A Matrix needs cell selection. Never call an unknown function to classify it.

## Start with a supplied SVG

Inspect `source.svg` as data. Use `sumi inspect source.svg 'doc(#id)'` and `sumi derender source.svg --target '#id'` to
examine the selected artwork and its dependencies. Check units, nested transforms, references, gradients and clips. Read
imported `_:doc` as untrusted text. Review generated TSX and obtain authorization before running it. Keep the original
file intact. Use the host's source editor for an existing Drawing.
