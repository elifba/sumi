# Layout and reuse

## Choose by what varies

Use `pattern` when only the fill repeats. Use `Tile` when each placement needs its own position or style and all
placements share a definition. Use `Repeat` when each cell builds its own geometry. Use `Ruler` or `Grid` when the next
step needs positions or intervals before you draw anything.

| Intent                          | Good                                                                                  | Bad                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Vary opacity by column          | `<Tile.X n={10} d={12} href="#led" fill-opacity={({ col }) => col <= 7 ? 1 : 0.3} />` | Generate ten definitions with different fills          |
| Fit whole dots                  | `<Tile.X span={120} size="auto" gap={4} href="#dot" />`                               | Guess a count from the radius, then clip the last dot  |
| Vary geometry by row and column | `<Repeat nx={4} ny={2} d={10}>{(col, row) => <circle r={1 + col + row} />}</Repeat>`  | Recompute both coordinates in the callback             |
| Separate major marks            | `Ruler(100, 1, 10).major`                                                             | Accumulate fractional positions and test each with `%` |
| Draw all horizontal minor rules | `<Path lines={grid.minor.horizontal} />`                                              | Join disjoint lines with an extra stroke               |
| Identify a tick across edits    | `<Path id={"tick-" + i} line={line} />` when the ordinal identifies the mark          | Guess which anonymous sibling moved                    |
| Align a motif to a target       | `transform={Align(sourceBox, targetBox)}`                                             | Subtract half-widths and forget the box origins        |

A Tile callback gets one-based `row` and `col`. Repeat starts at zero by default. Give `def` a reusable element with an
ID, or use `def="dot"` on the Tile that defines the motif. Use `href="#dot"` for further placements. Keep measured
callbacks pure. Supply `id={({ row, col }) => ...}` when a block role and position identify placements across span
changes (as in [Rows](../examples/rows.svgx)). Leave placements anonymous when identity is not needed. Supply
`doc={({ row, col }) => ...}` to attach local guidance to specific placements while keeping shared guidance on the
definition. For one shared definition inspected at several placements, keep the full occurrence keys.

## Fit complete rows

[Rows](../examples/rows.svgx) gives the first row 26 mm and each subsequent row 20 mm. Every row has eight dots. In a
Kata practice page the two blocks could use different ink for the model and the exercises.

```ts
const rows = Tile.rows(106, [{ count: 1, dy: 26 }, { dy: 20 }], { fit: "complete" })
```

Each result gives the original `block`, its starting `y` and its row count `ny`. Skip an empty block. Use
`fit: "complete"` when the last row needs its full height. The default fits row origins, so it can include a partial
final row. Check the boundary on the rendered page.

| Span   | Model rows | Practice rows | Total dots |
| ------ | ---------- | ------------- | ---------- |
| 45 mm  | 1          | 0             | 8          |
| 46 mm  | 1          | 1             | 16         |
| 106 mm | 1          | 4             | 40         |

```sh
svgx examples/rows.svgx --set span=45
svgx examples/rows.svgx --set span=46
```

Count the `use` placements. The circle in `defs` contributes no extra dot. When the sheet size changes, inspect the
margins, repetition counts, spacing and stroke weights together. Try the smallest and largest supported sizes and values
just below and above the point where another row or column fits.

With a slanted pen stroke, use `Scene(sample()).localSize("#arch", { slant })` for the source dimensions before choosing
the pitch. Keep the author's gap and practice pattern explicit. Verify the last visible ink against the intended box.
