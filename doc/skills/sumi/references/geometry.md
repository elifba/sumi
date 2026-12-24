# Math and geometry

Use `M` for scalars, `G` for points and shapes, and `Scene` for a placed drawing. Use them inside TypeScript helpers as
well as in SVGX. Keep a calculation only when another operation needs its result.

## Choose an operation

| Need                      | Good                                        | Bad                                                                   |
| ------------------------- | ------------------------------------------- | --------------------------------------------------------------------- |
| Raise a point             | `place.Y(p, -rise)`                         | Repeat `{ x: p.x, y: p.y - rise }` across drawings                    |
| Locate a box center       | `G.anchors(box).center`                     | `{ x: box.width / 2, y: box.height / 2 }` loses the origin            |
| Inset a box               | `G.inset(box, 3)`                           | Update x, y, width and height independently                           |
| Read direction and length | `G.polar(line)`                             | `Math.atan(dy / dx)` loses the quadrant                               |
| Snap to a finite guide    | `G.closest(line, p)`                        | Treat `G.project(line, p)` as a point                                 |
| Cross two infinite lines  | `G.intersect(G.equation(a), G.equation(b))` | Divide slopes and special-case vertical lines                         |
| Snap to a grid            | `G.snap(p, 5, origin)`                      | Round coordinates without accounting for the grid origin              |
| Step through a range      | `M.steps(0, 10, 4)` gives 0, 4, 8           | Assume the last value is always the endpoint                          |
| Compare a measured gap    | `M.zero(gap, 0.001)`                        | Round geometry before measuring                                       |
| Mark halfway by length    | `path.at({ fraction: 0.5 }).point`          | Assume `t: 0.5` halves the length                                     |
| Put normals every 6 units | `path.ticks({ step: 6, length: 4 })`        | Step through the curve parameter and estimate tangents by differences |

A `G.Line` retains both endpoints. A `G.Polar` holds length and angle. For finite intersections, check that the crossing
lies on both extents. `G.project` gives 0 at the start and 1 at the end. Parallel carriers can give `null`.

## A dial in a helper

Public angles are in degrees. In the default SVG frame positive angles turn clockwise from the right. To read a clock
bearing from the top, subtract 90° once at the conversion to drawing coordinates.

```ts
function tip(pivot: G.Point, fraction: number, length: number) {
  const bearing = M.lerpAngle(300, 60, fraction)
  return G.line(pivot, { length, angle: bearing - 90 }).to
}
```

At `fraction = 0.5`, a 54-unit hand starting at (70, 70) reaches (70, 16). For a display-only needle use
`Rotate(bearing, pivot)` on a needle already pointing up. Compute the tip when a label, hit test or join needs it.

## Fit once

```ts
const map = G.fit(path.bounds(), G.inset(box, 2))
const fitted = path.transform(map)
const mark = G.apply(map, pin.point)
```

Use the same map for the stroke and its mark. To recover a local pointer, apply `G.inverse(map)` to its position. A
singular map has no inverse. Report the missing direction or transform before proposing a drag.

## Measure a join

Read both locations in the same frame. `G.contact(a, b)` reports `distance`, the smaller angle between tangent lines in
`angle` and the signed change in travel direction in `turn`. Opposite travel can give 0° mismatch and 180° turn. Check
the intended direction as well as the gap. If a location lacks a tangent, report the gap alone with
`G.distance(a.point, b.point)`. Keep full precision until serialization or label formatting.
