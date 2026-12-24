<script lang="ts">
  import Code from "#lib/code.svelte"
  import Editor from "#lib/editor.svelte"
  import examples from "#lib/examples.json"
  import { highlight } from "#lib/highlight.ts"

  function example(name: string) {
    const item = examples.find((entry) => entry.name === name)
    if (!item) throw new Error("Missing example " + name)
    return item
  }
</script>

<svelte:head>
  <title>Math and Geometry · Sumi</title>
</svelte:head>

{#snippet sample(source: string)}
  <pre><Code tokens={highlight(source)} /></pre>
{/snippet}

<h1>Math and Geometry</h1>
<p>
  Use <a href="/dsl/#M"><code>M</code></a> to calculate a value and <a href="/dsl/#G"><code>G</code></a> to give it a
  position or a shape. Both names are available in SVGX. In TypeScript, import them from <code>@roktas/sumi</code>.
  Angles use degrees. Distances use the units of your drawing.
</p>
<nav aria-label="In this guide">
  <a href="#dial">Angles and Steps</a>
  <a href="#arch">Bézier Curves</a>
  <a href="#locations">Path Locations</a>
  <a href="#edits">Node Edits</a>
  <a href="#fit">Fit and Measure</a>
  <a href="#placements">Placed Paths</a>
</nav>

<section aria-labelledby="dial">
  <h2 id="dial">Turn a Needle Through Zero</h2>
  <p>
    A dial starts at 300° and ends at 60°. The arithmetic midpoint is 180°, on the far side of the dial.
    <code>M.lerpAngle</code> follows the shorter turn. In <strong>Parameters</strong>, set <strong>Fraction</strong> to
    0.5 and select <strong>Run</strong>. The needle should point straight up at 0°.
  </p>
  <Editor compact example={example("bearings")} />
  <p>
    <code>G.line</code> measures angles clockwise from the positive x-axis in the default SVG coordinate system. Subtract
    90° to put zero at the top. Each mark starts and ends at a different radius on the same bearing.
  </p>
  {@render sample(`const pivot = { x: 70, y: 70 }
const angle = M.lerpAngle(300, 60, 0.5) - 90
const tip = G.line(pivot, { length: 54, angle }).to  // { x: 70, y: 16 }`)}
  <dl>
    <dt><code>M.steps(0, 60, 1)</code></dt>
    <dd>Give each of the 61 marks an index. The last value appears only if a step lands on it.</dd>
    <dt><code>M.remap(15, 0, 60, 0, 1)</code></dt>
    <dd>Convert mark 15 to a fraction of 0.25. Use <code>M.clamp</code> to limit the input.</dd>
    <dt><code>M.lerp(46, 54, 0.5)</code></dt>
    <dd>Find the radius halfway along a major mark, 50.</dd>
    <dt><code>M.snap(17, 5)</code></dt>
    <dd>Snap the needle to the nearest 5° mark, 15°. Use <code>G.snap</code> for a point on a grid.</dd>
    <dt><code>M.snap(1.15, 0.1, 1)</code></dt>
    <dd>Start the grid at 1. Halfway between 1.1 and 1.2, choose the higher mark, 1.2.</dd>
    <dt><code>M.turn(300, 60)</code></dt>
    <dd>
      Get the signed turn of +120°. For an axis with no arrowhead, pass <code>{"{ period: 180 }"}</code> to
      <code>M.lerpAngle</code>.
    </dd>
  </dl>
</section>

<section aria-labelledby="arch">
  <h2 id="arch">Raise the Crown of a Bézier Curve</h2>
  <p>
    The dashed curve is the original arch. Squares mark its edited nodes. The two circles control the tangent at the
    crown. Set <strong>Rise</strong> to 0 and select <strong>Run</strong>. The curves coincide. Raise the crown by 12
    mm, then double <strong>Step</strong> to 12 mm to spread out the short marks.
  </p>
  <Editor compact example={example("bezier")} />
  <p>
    Start at the left foot. Give <code>cubic</code> two controls and the right foot. Inserting a node splits the curve without
    changing its shape. Moving that node carries both adjacent cubic controls with it. A negative y offset moves the crown
    up.
  </p>
  {@render sample(`const arch = G.path({ x: 12, y: 75 })
  .cubic({ x: 12, y: 7 }, { x: 128, y: 7 }, { x: 128, y: 75 })
const { path, node } = arch.insert(arch.top(), { select: true })
const raised = path.move(node, place.Y(node.point, -12))
const crown = raised.node(node).point  // { x: 70, y: 12 }`)}
  <p>
    Each edit returns a new path. Keep <code>arch</code> for comparison. Draw <code>{"<Path d={raised} />"}</code> or
    pass an array of contours to <code>d</code> for a compound shape. Each contour can combine <code>line</code>,
    <code>quadratic</code>, <code>cubic</code> and <code>arc</code>. Use <code>close()</code>
    to connect the last node to the first.
  </p>
</section>

<section aria-labelledby="locations">
  <h2 id="locations">Choose a Location</h2>
  <p>
    The midpoint of a Bézier parameter rarely divides the length in half. Use a straight but unevenly parameterized
    quadratic to see the difference.
  </p>
  {@render sample(`const stroke = G.path({ x: 0, y: 0 }).quadratic({ x: 2, y: 0 }, { x: 10, y: 0 })
stroke.at({ t: 0.5 }).point.x         // 3.5
stroke.at({ fraction: 0.5 }).point.x  // about 5
stroke.at({ distance: 7 }).point.x    // about 7`)}
  <dl>
    <dt><code>{"raised.at({ edge: 1, t: 0 })"}</code></dt>
    <dd>Start on the second edge. Indices start at zero. You can omit the edge on a single curve.</dd>
    <dt><code>raised.top()</code></dt>
    <dd>
      Find the unique uppermost location. For a flat top or a tie, choose an edge explicitly. Use
      <code>bounds()</code> if you only need the box.
    </dd>
    <dt><code>raised.nearest(point)</code></dt>
    <dd>
      Get all equally near locations. A whole interval can tie, for example on a circle around its center. In that case
      the result is <code>null</code>.
    </dd>
    <dt><code>{"raised.along({ step: 6 })"}</code></dt>
    <dd>
      Walk the curve by length. Use each location’s <code>point</code>, <code>tangent(4)</code> or
      <code>normal(4)</code>. At a cusp you can still read the point, but the tangent changes direction there. Both line
      requests raise <code>RangeError</code>.
    </dd>
    <dt><code>{"raised.ticks({ step: 6, length: 4 })"}</code></dt>
    <dd>
      Make the normal lines in one call. Pass them to <code>{"<Path lines={ticks} />"}</code>. Both calls limit the
      result to 1000 marks by default. On a closed path they visit the seam once.
    </dd>
  </dl>
</section>

<section aria-labelledby="edits">
  <h2 id="edits">Edit a Node or Pull a Curve</h2>
  <p>
    To keep the original two endpoints and the same number of edges, pull the curve at an interior location. The
    controls move to bring that location to the target. On an asymmetric curve the highest point can then occur
    elsewhere. Measure the result with <code>top()</code>.
  </p>
  {@render sample(`const pin = arch.top()
const pulled = arch.pull(pin, place.Y(pin.point, -12))
const tilted = raised.control(node, "out", { x: 94, y: 16 }, { mode: "smooth" })`)}
  <p>
    The second edit uses the node from the split arch. <code>smooth</code> aligns the opposite cubic control and keeps
    its length. <code>symmetric</code> mirrors the moved control. The default, <code>cusp</code>, moves one control
    independently. Read the updated controls with <code>tilted.node(node)</code>.
  </p>
  <p>
    Use <code>split</code> to get two open paths and <code>join</code> to connect matching ends. Use
    <code>reverse()</code> to change travel direction. After a split or join, select nodes on the new paths. Query locations
    again after any edit.
  </p>
</section>

<section aria-labelledby="fit">
  <h2 id="fit">Fit a Stroke to a Practice Box</h2>
  <p>
    Leave a 2 mm margin inside a 36 × 24 mm box. Fit the raised arch into that space and use the same transform for its
    crown. The drawing keeps its proportions. This arch touches the left and right edges of the inner box, with equal
    space above and below it.
  </p>
  {@render sample(`const box = { x: 10, y: 8, width: 36, height: 24 }
const inner = G.inset(box, 2)
const map = G.fit(raised.bounds(), inner)
const fitted = raised.transform(map)
const mark = G.apply(map, crown)
const gap = G.distance(mark, fitted.top().point)
const aligned = M.zero(gap, 0.001)`)}
  <p>
    The gap should be zero within 0.001 mm. Keep the full coordinates for the comparison. Use
    <code>M.round(gap, 3)</code> for a label. If the user points at the fitted copy,
    <code>G.apply(G.inverse(map), mark)</code> takes the mark back to the original arch.
  </p>
  <dl>
    <dt><code>G.anchors(inner)</code></dt>
    <dd>Get the center and four corners for labels or guides.</dd>
    <dt><code>fitted.transform(G.scale(-1, 1, 28, 0))</code></dt>
    <dd>Reflect the stroke across the center line of the box at x = 28. The first node moves to the right.</dd>
    <dt><code>G.closest(line, mark)</code></dt>
    <dd>
      Find the closest point on a finite guide. <code>G.project</code> gives a parameter that can go past either end.
    </dd>
    <dt><code>G.polar(line)</code></dt>
    <dd>Read the guide’s length and direction. <code>G.vector</code> converts a length and angle to a displacement.</dd>
    <dt><code>fitted.length(0.001)</code></dt>
    <dd>
      Measure the stroke within an absolute tolerance. If subdivision reaches its limit, the result is
      <code>null</code>.
    </dd>
  </dl>
</section>

<section aria-labelledby="placements">
  <h2 id="placements">Measure a Placed Path</h2>
  <p>
    A repeated letter can have several placements. Use the exact <code>stableKey</code> from the Scene to pick one. By
    default, <code>scene.path</code> measures in document millimeters. Pass <code>{'{ space: "local" }'}</code> to work in
    the definition’s coordinates.
  </p>
  {@render sample(`const sheet = (
  <SVG size={[140, 168]}>
    <Path id="arch" d={raised} fill="none" stroke="black" />
    <use id="copy" href="#arch" transform={Rotate(180, { x: 70, y: 84 })} />
  </SVG>
)
const scene = Scene(sheet)
const a = scene.path("#arch").top()
const b = scene.path("#copy/#arch").at({ corresponding: a })
const { distance, angle: mismatch, turn } = G.contact(a, b)`)}
  <p>
    Correspondence follows the same edge and parameter on another placement of the same contour. The half-turn takes the
    crown from y = 12 to y = 156. The gap is 144 mm. The tangent lines are parallel, so <code>mismatch</code> is 0°.
    Travel reverses, so the magnitude of <code>turn</code> is 180°.
  </p>
  <p>
    An agent can preview a move with a structured request to <code>inspect</code>. Check the affected placements and the
    bounds before changing a shared definition. The preview leaves the source intact.
  </p>
  {@render sample(`const preview = scene.inspectPath({
  op: "move", stableKey: "#arch", where: "top", byMm: { x: 0, y: -2 }
})
if (preview.op === "move") {
  preview.affected  // ["#arch", "#copy/#arch"]
  preview.afterBoundsMm.y // 10
}`)}
  <p>
    To run all seven snippets together, put them in order in an SVGX file and add
    <code>sheet</code> on the last line to draw both arches.
  </p>
  <p>
    Continue with <a href="/examples/arc/">an elliptical arc</a>,
    <a href="/examples/hatch/">hatching inside a shape</a> or
    <a href="/examples/arches/">rows of measured pen strokes</a>.
  </p>
</section>

<style>
  p {
    max-inline-size: 74ch;
    line-height: 1.65;
    overflow-wrap: anywhere;
  }
  nav {
    display: flex;
    flex-wrap: wrap;
    gap: 0.7rem 1.5rem;
    font-weight: 600;
  }
  nav a {
    color: var(--accent);
  }
  h2 {
    scroll-margin-block-start: 5rem;
    margin-block-start: clamp(2rem, 5cqi, 4rem);
    padding-block-start: 1rem;
    border-block-start: 1px solid var(--divider);
  }
  pre {
    overflow: auto;
    font: 0.9rem/1.65 var(--font-mono);
    padding: 1rem;
    border-inline-start: 3px solid var(--accent);
    background: var(--soft);
  }
  dl {
    display: grid;
    gap: 0.35rem 1.5rem;
    align-items: baseline;
    overflow-wrap: anywhere;
    line-height: 1.5;
  }
  dt {
    font-weight: 600;
    margin-block-start: 0.75rem;
  }
  dd {
    max-inline-size: 60ch;
    margin: 0;
  }
  @container (width >= 48rem) {
    dl {
      grid-template-columns: minmax(16rem, 1fr) 2fr;
    }
  }
</style>
