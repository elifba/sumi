<script lang="ts">
  import { guides } from "#lib/guides.ts"
  const guide = guides.find(({ name }) => name === "geometry")!
  import Topics from "#lib/topics.svelte"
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
  <title>Geometry · Sumi</title>
</svelte:head>

<Topics />
<h1>Geometry</h1>
<p>
  Use <a href="/docs/math/"><code>M</code></a> to calculate a value and <a href="/api/#G.path"><code>G</code></a> to
  give it a position or a shape. Both names are available in SVGX. In TypeScript, import them from
  <code>@roktas/sumi</code>. Angles use degrees. Distances use the units of your drawing.
</p>
<nav aria-label="In this guide">
  {#each guide.sections as part (part.id)}<a href={"#" + part.id}>{part.title}</a>{/each}
</nav>
{#each guide.sections as part (part.id)}
  <section aria-labelledby={part.id}>
    <h2 id={part.id}>{part.title}</h2>
    {#if part.id === "dial"}
      <p>
        A dial starts at 300° and ends at 60°. The arithmetic midpoint is 180°, on the far side of the dial.
        <code>M.lerpAngle</code> follows the shorter turn. In <strong>Parameters</strong>, set
        <strong>Fraction</strong> to 0.5 and select <strong>Run</strong>. The needle should point straight up at 0°.
      </p>

      <p>
        <code>G.line</code> measures angles clockwise from the positive x-axis in the default SVG coordinate system. Subtract
        90° to put zero at the top. Each mark starts and ends at a different radius on the same bearing.
      </p>
    {:else if part.id === "arch"}
      <p>
        The dashed curve is the original arch. Squares mark its edited nodes. The two circles control the tangent at the
        crown. Set <strong>Rise</strong> to 0 and select <strong>Run</strong>. The curves coincide. Raise the crown by
        12 mm, then double <strong>Step</strong> to 12 mm to spread out the short marks.
      </p>

      <p>
        Start at the left foot. Give <code>cubic</code> two controls and the right foot. Inserting a node splits the curve
        without changing its shape. Moving that node carries both adjacent cubic controls with it. A negative y offset moves
        the crown up.
      </p>
    {:else if part.id === "locations"}
      <p>
        The midpoint of a Bézier parameter rarely divides the length in half. Use a straight but unevenly parameterized
        quadratic to see the difference.
      </p>
    {:else if part.id === "edits"}
      <p>
        To keep the original two endpoints and the same number of edges, pull the curve at an interior location. The
        controls move to bring that location to the target. On an asymmetric curve the highest point can then occur
        elsewhere. Measure the result with <code>top()</code>.
      </p>
    {:else if part.id === "fit"}
      <p>
        Leave a 2 mm margin inside a 36 × 24 mm box. Fit the raised arch into that space and use the same transform for
        its crown. The drawing keeps its proportions. This arch touches the left and right edges of the inner box, with
        equal space above and below it.
      </p>
    {:else if part.id === "placements"}
      <p>
        A repeated letter can have several placements. Use the exact <code>stableKey</code> from the Scene to pick one.
        By default, <code>scene.path</code> measures in document millimeters. Pass
        <code>{'{ space: "local" }'}</code> to work in the definition’s coordinates.
      </p>
    {/if}
    {#if part.example}<Editor compact example={example(part.example)} />{/if}
    {#if part.code}
      <pre><Code tokens={highlight(part.code)} /></pre>
    {/if}
    {#if part.id === "dial"}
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
    {:else if part.id === "arch"}
      <p>
        Each edit returns a new path. Keep <code>arch</code> for comparison. Draw
        <code>{"<Path d={raised} />"}</code> or pass an array of contours to <code>d</code> for a compound shape. Each
        contour can combine <code>line</code>, <code>quadratic</code>, <code>cubic</code> and <code>arc</code>. Use
        <code>close()</code>
        to connect the last node to the first.
      </p>
      <p>
        Both <code>quadratic</code> and <code>cubic</code> draw Bézier curves. A quadratic has one control. A cubic has
        two, one at each end. In TypeScript, <code>G.Bezier</code> accepts either <code>G.Quadratic</code> or
        <code>G.Cubic</code>. Read <code>arch.edge(0).curve?.kind</code> to see which one you drew here. The result is
        <code>"cubic"</code>. In <a href="/examples/heart/">Heart</a>, change Depth to reshape the two quadratic curves
        that meet at the tip.
      </p>
    {:else if part.id === "locations"}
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
          Get all equally near locations. A whole interval can tie, for example on a circle around its center. In that
          case the result is <code>null</code>.
        </dd>
        <dt><code>{"raised.along({ step: 6 })"}</code></dt>
        <dd>
          Walk the curve by length. Use each location’s <code>point</code>, <code>tangent(4)</code> or
          <code>normal(4)</code>. At a cusp you can still read the point, but the tangent changes direction there. Both
          line requests raise <code>RangeError</code>.
        </dd>
        <dt><code>{"raised.ticks({ step: 6, length: 4 })"}</code></dt>
        <dd>
          Make the normal lines in one call. Pass them to <code>{"<Path lines={ticks} />"}</code>. For
          <a href="/docs/inspect/">individual comparisons</a>, give each tick its own <code>Path</code> and ID. Both calls
          limit the result to 1000 marks by default. On a closed path they visit the seam once.
        </dd>
      </dl>
    {:else if part.id === "edits"}
      <p>
        The second edit uses the node from the split arch. <code>smooth</code> aligns the opposite cubic control and
        keeps its length. <code>symmetric</code> mirrors the moved control. The default, <code>cusp</code>, moves one
        control independently. Read the updated controls with <code>tilted.node(node)</code>.
      </p>
      <p>
        Use <code>split</code> to get two open paths and <code>join</code> to connect matching ends. Use
        <code>reverse()</code> to change travel direction. After a split or join, select nodes on the new paths. Query locations
        again after any edit.
      </p>
    {:else if part.id === "fit"}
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
        <dd>
          Read the guide’s length and direction. <code>G.vector</code> converts a length and angle to a displacement.
        </dd>
        <dt><code>fitted.length(0.001)</code></dt>
        <dd>
          Measure the stroke within an absolute tolerance. If subdivision reaches its limit, the result is
          <code>null</code>.
        </dd>
      </dl>
    {:else if part.id === "placements"}
      <p>
        Correspondence follows the same edge and parameter on another placement of the same contour. The half-turn takes
        the crown from y = 12 to y = 156. The gap is 144 mm. The tangent lines are parallel, so <code>mismatch</code> is
        0°. Travel reverses, so the magnitude of <code>turn</code> is 180°.
      </p>
      <p>
        An agent can preview a move with a structured request to <code>inspect</code>. Check the affected placements and
        the bounds before changing a shared definition. The preview leaves the source intact.
      </p>
    {:else if part.id === "preview"}
      <p>
        To run all seven snippets together, put them in order in an SVGX file and add
        <code>sheet</code> on the last line to draw both arches.
      </p>
      <p>
        Continue with <a href="/examples/arc/">an elliptical arc</a>,
        <a href="/examples/hatch/">hatching inside a shape</a> or
        <a href="/examples/arches/">rows of measured pen strokes</a>.
      </p>
    {/if}
  </section>
{/each}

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
