# Editable paths

Use a path when a construction must survive an edit. `G.path(start)` begins one subpath. Append `line(to)`,
`quadratic(control, to)`, `cubic(first, last, to)` or `arc(to, options)`. Call `close()` to join the last node to the
first. Render a path with `<Path d={path} />` or several contours with `<Path d={[outer, hole]} />`.

## Choose the constraint

| Keep                                      | Good                                                        | Bad                                               |
| ----------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------- |
| The exact shape while adding a node       | `const { path, node } = arch.insert(pin, { select: true })` | Fit a replacement curve through sampled points    |
| The two endpoints and the number of edges | `arch.pull(pin, target)` inside a Bézier                    | Insert a node and try to remove it later          |
| The chosen node                           | `const next = path.move(node, target)`                      | Mutate `node.point` or discard the returned path  |
| A smooth join                             | `path.control(node, "out", target, { mode: "smooth" })`     | Guess the opposite control by eye                 |
| Two separately drawable pieces            | `arch.split(pin)` on an open path                           | Treat an inserted node as a cut                   |
| An existing branch at a crossing          | `path.at({ edge: 2, t: 0.4 })`                              | Re-select the first match at the same coordinates |

`cusp` changes one control independently. `smooth` preserves the opposite length while aligning the controls.
`symmetric` mirrors the length too. Check which controls exist. A quadratic has one shared control and a cubic has two.
Read `path.edge(i).curve?.kind` for `"quadratic"`, `"cubic"` or `"arc"`. A line has `curve: null`. Read fresh locations
after edits. When a node disappears, release its selection.

## Choose the location

A node is an endpoint. A location can be anywhere along an edge. On the quadratic below, the halfway parameter and the
halfway distance give different points.

```ts
const stroke = G.path({ x: 0, y: 0 }).quadratic({ x: 2, y: 0 }, { x: 10, y: 0 })
stroke.at({ t: 0.5 }).point.x // 3.5
stroke.at({ fraction: 0.5 }).point.x // about 5
stroke.at({ distance: 7 }).point.x // about 7
```

Use `top()` for a unique highest point. If several points tie, retain an explicit edge and parameter. Edge, node and
subpath indices start at zero. Use `other.at({ corresponding: pin })` on the same subpath of two unedited placements
from one Scene. Nonuniform scaling can change the length fraction of the same point.

## Preview a two-millimeter lift

[Crown](../examples/crown.svgx) inserts a node at the highest point before it moves the node. Moving it carries both
adjacent cubic controls with it. Run these commands from the skill directory.

```sh
sumi inspect examples/crown.svgx '{"op":"move","stableKey":"#arch","where":"top","byMm":{"x":0,"y":-2}}'
sumi render examples/crown.svgx --set rise=6
sumi verify examples/crown.svgx --set rise=6
```

The first command returns a preview. Compare `beforeBoundsMm.y` (6) and `afterBoundsMm.y` (4). Inspect `edgesMm` for the
two feet and the resulting curve. Check `affected` before choosing an override. Here both copies share Rise. The other
commands render and verify that override. This Drawing declares no custom Checks. Measure the actual extrema and
endpoints on the candidate. A different point can become the highest after an edit.
