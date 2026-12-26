import { samples } from "./snippets.ts"

export type Note = string | [term: string, description: string][]

export type Section = {
  id?: string
  title: string
  text: string
  lead?: string[]
  notes?: Note[]
  code?: string
  language?: "sh" | "ts" | "tsx" | "json"
  example?: string
}

export type Guide = {
  name: string
  title: string
  summary: string
  intro?: string
  resources?: { name: string; href: string; text: string }[]
  sections: Section[]
}

export function sectionId({ id, title }: Section) {
  return id ?? title.toLowerCase().replaceAll(" ", "-")
}

export const guidePath = (name: string) => "/docs/" + name + "/"

export const guides: Guide[] = [
  {
    name: "drawing",
    resources: [
      {
        name: "Sumi package",
        href: "https://github.com/elifba/sumi",
        text: "Run the editor here, or install the package with Node 26 or later to use svgx and sumi locally.",
      },
    ],
    title: "Drawing",
    summary: "Draw a circle, give it a parameter and save the SVG.",
    sections: [
      {
        title: "First Drawing",
        text: "Save this as dot.svgx. The canvas is 40 mm square. The circle starts at its center with a radius of 8 mm. SVGX supplies the drawing names and takes the last expression as the result.",
        code: `const center = 20

SVG(
  { size: 40, params: { radius: mm(8, [2, 18]) }, style: { ink: color("purple") } },
  (p, s) => <circle id="dot" cx={center} cy={center} r={p.radius} fill={s.ink} />,
)`,
      },
      {
        title: "Size and Color",
        text: "With Sumi on your PATH, print the SVG or save a blue circle with a radius of 12 mm. The radius changes the geometry. The ink changes only the appearance. Use a fresh output name to keep the first file.",
        language: "sh",
        code: "svgx dot.svgx\nsumi render dot.svgx --set radius=12 --style ink=blue --output blue.svg",
      },
      {
        title: "Try a Row",
        text: "In Parameters, double Radius from 6 to 12 and select Run. Fewer dots fit. Change Ink and run again. The count stays the same.",
        example: "dots",
      },
      {
        title: "TypeScript",
        text: "In a TSX module, export the Drawing as default. A host imports a callable Drawing and passes overrides when it needs a document. For a static SVG document, pass it directly to exportSVG. Save this host as draw.ts beside dot.svgx and run node --import @elifba/sumi/register draw.ts with Node 26.",
        language: "ts",
        code: `import { exportSVG, isParametric } from "@elifba/sumi"
import drawing from "./dot.svgx"

const document = isParametric(drawing) ? drawing({ radius: 12 }) : drawing
console.log(exportSVG(document))`,
      },
    ],
  },
  {
    name: "layout",
    title: "Layout",
    summary: "Fit rows, repeat a motif and align labels with ticks.",
    sections: [
      {
        title: "Shared Shapes",
        text: "Tile.X reuses one SVG definition. A 6 mm dot and a 2 mm gap let five dots fit in 40 mm. Automatic sizing measures the circle and centers the row. Use Repeat.X when each item needs different geometry.",
        code: `<SVG size={[40, 12]}>
  <Tile.X span={40} size="auto" gap={2} align="center" def="dot">
    <circle cy={6} r={3} />
  </Tile.X>
</SVG>`,
      },
      {
        title: "Complete Rows",
        text: "Reserve 26 mm for the first row. The remaining 80 mm fit four practice rows. Set Span to 45 in the editor, then to 46. The first complete practice row appears at 46 mm.",
        code: 'Tile.rows(106, [{ count: 1, dy: 26 }, { dy: 20 }], { fit: "complete" })',
        example: "arches",
      },
      {
        title: "Labels",
        text: "Ruler gives the tick positions. Omit the endpoints for this design and let SVG center the text. A wider label stays centered when the font changes.",
        code: `const labels = Ruler(100, 1, 10).major.slice(1, -1)

<SVG size={[100, 14]}>
  {labels.map(x => <text x={x} y={9} font-size={4} text-anchor="middle">{x}</text>)}
</SVG>`,
        example: "ruler",
      },
    ],
  },
  {
    name: "math",
    title: "Math",
    summary: "Turn through zero, divide a span and snap to a grid.",
    sections: [
      {
        title: "Angles",
        text: "M uses degrees. A dial that moves from 300° to 60° passes through zero. Set Fraction to 0.5 and run the example. The hand points up. Subtract 90° because the default SVG x-axis points right.",
        code: `const bearing = M.lerpAngle(300, 60, 0.5)  // 0
const pivot = { x: 70, y: 70 }
const tip = G.line(pivot, { length: 54, angle: bearing - 90 }).to  // (70, 16)`,
        example: "bearings",
      },
      {
        title: "Steps",
        text: "Use a step when the spacing matters. Use a fraction when the endpoints matter. A 4 mm step stops at 8 on a 10 mm ruler. Four equal intervals put the last mark at 10.",
        code: `M.steps(0, 10, 4)                         // [0, 4, 8]
M.steps(0, 4, 1).map(i => M.lerp(0, 10, i / 4))  // [0, 2.5, 5, 7.5, 10]
M.remap(15, 0, 60, 0, 1)                 // 0.25`,
      },
      {
        title: "Precision",
        text: "Snap an input to a grid. Keep the unrounded geometry for later measurements. Use an absolute tolerance in the same unit for comparisons and round only the displayed value.",
        code: `M.snap(17, 5)                  // 15
M.snap(1.15, 0.1, 1)          // 1.2
M.equal(12, 12.0004, 0.001)   // true
M.round(12.0004, 3)           // 12`,
      },
    ],
  },
  {
    name: "geometry",
    title: "Geometry",
    summary: "Edit a Bézier curve, fit it to a box and measure a placed copy.",
    intro:
      "Use [`M`](/docs/math/) to calculate a value and [`G`](/api/#G.path) to give it a position or a shape. Both names are available in SVGX. In TypeScript, import them from `@elifba/sumi`. Angles use degrees. Distances use the units of your drawing.",
    sections: [
      {
        title: "Dial Angles",
        text: "Run these snippets in sequence in one SVGX file. Use degrees and subtract 90° for a dial with zero at the top.",
        id: "dial",
        lead: [
          "A dial starts at 300° and ends at 60°. The arithmetic midpoint is 180°, on the far side of the dial. `M.lerpAngle` follows the shorter turn. In **Parameters**, set **Fraction** to 0.5 and select **Run**. The needle should point straight up at 0°.",
          "`G.line` measures angles clockwise from the positive x-axis in the default SVG coordinate system. Subtract 90° to put zero at the top. Each mark starts and ends at a different radius on the same bearing.",
        ],
        notes: [
          [
            [
              "M.steps(0, 60, 1)",
              "Give each of the 61 marks an index. The last value appears only if a step lands on it.",
            ],
            ["M.remap(15, 0, 60, 0, 1)", "Convert mark 15 to a fraction of 0.25. Use `M.clamp` to limit the input."],
            ["M.lerp(46, 54, 0.5)", "Find the radius halfway along a major mark, 50."],
            ["M.snap(17, 5)", "Snap the needle to the nearest 5° mark, 15°. Use `G.snap` for a point on a grid."],
            ["M.snap(1.15, 0.1, 1)", "Start the grid at 1. Halfway between 1.1 and 1.2, choose the higher mark, 1.2."],
            [
              "M.turn(300, 60)",
              "Get the signed turn of +120°. For an axis with no arrowhead, pass `{ period: 180 }` to `M.lerpAngle`.",
            ],
          ],
        ],
        code: samples.dial,
        example: "bearings",
      },
      {
        title: "Bézier Curves",
        text: "A quadratic Bézier has one control. A cubic has two. Insert a node into the cubic without changing its shape, then lift the node with its controls. Draw the result with <Path d={raised} />.",
        id: "arch",
        lead: [
          "The dashed curve is the original arch. Squares mark its edited nodes. The two circles control the tangent at the crown. Set **Rise** to 0 and select **Run**. The curves coincide. Raise the crown by 12 mm, then double **Step** to 12 mm to spread out the short marks.",
          "Start at the left foot. Give `cubic` two controls and the right foot. Inserting a node splits the curve without changing its shape. Moving that node carries both adjacent cubic controls with it. A negative y offset moves the crown up.",
        ],
        notes: [
          "Each edit returns a new path. Keep `arch` for comparison. Draw `<Path d={raised} />` or pass an array of contours to `d` for a compound shape. Each contour can combine `line`, `quadratic`, `cubic` and `arc`. Use `close()` to connect the last node to the first.",
          'Both `quadratic` and `cubic` draw Bézier curves. A quadratic has one control. A cubic has two, one at each end. In TypeScript, `G.Bezier` accepts either `G.Quadratic` or `G.Cubic`. Read `arch.edge(0).curve?.kind` to see which one you drew here. The result is `"cubic"`. In [Heart](/examples/heart/), change Depth to reshape the two quadratic curves that meet at the tip.',
        ],
        code: samples.arch,
        example: "bezier",
      },
      {
        title: "Path Locations",
        text: "Choose an edge parameter, a fraction of the full length or a distance. An extreme must be unique. For a tie, specify an edge and t.",
        id: "locations",
        lead: [
          "The midpoint of a Bézier parameter rarely divides the length in half. Use a straight but unevenly parameterized quadratic to see the difference.",
        ],
        notes: [
          [
            [
              "raised.at({ edge: 1, t: 0 })",
              "Start on the second edge. Indices start at zero. You can omit the edge on a single curve.",
            ],
            [
              "raised.top()",
              "Find the unique uppermost location. For a flat top or a tie, choose an edge explicitly. Use `bounds()` if you only need the box.",
            ],
            [
              "raised.nearest(point)",
              "Get all equally near locations. A whole interval can tie, for example on a circle around its center. In that case the result is `null`.",
            ],
            [
              "raised.along({ step: 6 })",
              "Walk the curve by length. Use each location’s `point`, `tangent(4)` or `normal(4)`. At a cusp you can still read the point, but the tangent changes direction there. Both line requests raise `RangeError`.",
            ],
            [
              "raised.ticks({ step: 6, length: 4 })",
              "Make the normal lines in one call. Pass them to `<Path lines={ticks} />`. For [individual comparisons](/docs/inspect/), give each tick its own `Path` and ID. Both calls limit the result to 1000 marks by default. On a closed path they visit the seam once.",
            ],
          ],
        ],
        code: samples.locations,
      },
      {
        title: "Node Edits",
        text: "Pull an interior point without splitting. Use smooth for aligned controls and symmetric for mirrored lengths. Read the new path after each edit.",
        id: "edits",
        lead: [
          "To keep the original two endpoints and the same number of edges, pull the curve at an interior location. The controls move to bring that location to the target. On an asymmetric curve the highest point can then occur elsewhere. Measure the result with `top()`.",
        ],
        notes: [
          "The second edit uses the node from the split arch. `smooth` aligns the opposite cubic control and keeps its length. `symmetric` mirrors the moved control. The default, `cusp`, moves one control independently. Read the updated controls with `tilted.node(node)`.",
          "Use `split` to get two open paths and `join` to connect matching ends. Use `reverse()` to change travel direction. After a split or join, select nodes on the new paths. Query locations again after any edit.",
        ],
        code: samples.edits,
      },
      {
        title: "Fit and Measure",
        text: "Fit the curve and transform its crown by the same map. Test the residual in the output unit.",
        id: "fit",
        lead: [
          "Leave a 2 mm margin inside a 36 × 24 mm box. Fit the raised arch into that space and use the same transform for its crown. The drawing keeps its proportions. This arch touches the left and right edges of the inner box, with equal space above and below it.",
        ],
        notes: [
          "The gap should be zero within 0.001 mm. Keep the full coordinates for the comparison. Use `M.round(gap, 3)` for a label. If the user points at the fitted copy, `G.apply(G.inverse(map), mark)` takes the mark back to the original arch.",
          [
            ["G.anchors(inner)", "Get the center and four corners for labels or guides."],
            [
              "fitted.transform(G.scale(-1, 1, 28, 0))",
              "Reflect the stroke across the center line of the box at x = 28. The first node moves to the right.",
            ],
            [
              "G.closest(line, mark)",
              "Find the closest point on a finite guide. `G.project` gives a parameter that can go past either end.",
            ],
            [
              "G.polar(line)",
              "Read the guide’s length and direction. `G.vec` converts a length and angle to a displacement.",
            ],
            [
              "fitted.length(0.001)",
              "Measure the stroke within an absolute tolerance. If subdivision reaches its limit, the result is `null`.",
            ],
          ],
        ],
        code: samples.fit,
      },
      {
        title: "Placed Paths",
        text: "Read a second occurrence by stableKey. Correspondence follows the same edge and parameter, including through a rotated placement.",
        id: "placements",
        lead: [
          'A repeated letter can have several placements. Use the exact `stableKey` from the Scene to pick one. By default, `scene.path` measures in document millimeters. Pass `{ space: "local" }` to work in the definition’s coordinates.',
        ],
        notes: [
          "Correspondence follows the same edge and parameter on another placement of the same contour. The half-turn takes the crown from y = 12 to y = 156. The gap is 144 mm. The tangent lines are parallel, so `mismatch` is 0°. Travel reverses, so the magnitude of `turn` is 180°.",
          "An agent can preview a move with a structured request to `inspect`. Check the affected placements and the bounds before changing a shared definition. The preview leaves the source intact.",
        ],
        code: samples.placements,
      },
      {
        title: "Preview",
        text: "Inspect both affected occurrences before changing their shared definition. End the SVGX file with sheet on its own line.",
        id: "preview",
        lead: [
          "Inspect both affected occurrences before changing their shared definition. End the SVGX file with `sheet` on its own line.",
        ],
        notes: [
          "To run all seven snippets together, put them in order in an SVGX file and add `sheet` on the last line to draw both arches.",
          "Continue with [an elliptical arc](/examples/arc/), [hatching inside a shape](/examples/hatch/) or [rows of measured pen strokes](/examples/arches/).",
        ],
        code: samples.preview,
      },
    ],
  },
  {
    name: "variants",
    title: "Variants",
    summary: "Generate several drawings from one set of parameters.",
    sections: [
      {
        title: "A Matrix",
        text: "Save this as widths.svgx. The axis selects gaps of 4 and 8 mm. The extra candidate of 6 mm is available for a later choice. It produces no drawing yet.",
        code: `const row = SVG(
  { size: [80, 14], params: { gap: mm(4, [1, 12]) } },
  ({ gap }) => (
    <Tile.X span={80} size="auto" gap={gap} def="dot">
      <circle cy={7} r={3} />
    </Tile.X>
  ),
)

matrix({ drawing: row, axes: { gap: axis([4, 8], { candidates: [4, 6, 8] }) } })`,
      },
      {
        title: "Select a Cell",
        text: "Inspect the Matrix to read the generated IDs. Render all cells to get two results in order. To choose only one, replace --matrix with --variant and the exact ID. Computed axes come from derived values or drawing keys.",
        language: "sh",
        code: "sumi inspect widths.svgx matrix\nsumi render widths.svgx --matrix",
      },
      {
        title: "Style Profiles",
        text: "Use a Profile when the same geometry needs different colors. Switch the site theme and compare the two gradients in Orb. Both drawings keep the same circle.",
        example: "orb",
      },
    ],
  },
  {
    name: "inspect",
    resources: [
      {
        name: "Download bezier.svgx",
        href: "/examples/bezier.svgx",
        text: "Read the source before you run the Drawing.",
      },
    ],
    title: "Inspect",
    summary: "Trace a shape, preview an edit and verify the result.",
    sections: [
      {
        title: "Find the Target",
        text: "For a trusted Drawing, inspect the sheet and find the stable key for the arch in the list of anchors.",
        language: "sh",
        code: `sumi inspect bezier.svgx brief
sumi inspect bezier.svgx anchors`,
      },
      {
        title: "Move the Crown",
        text: "The preview changes the top from 16 to 14 mm. Read affected before changing a shared definition. Set Rise to 10 in the editor to reproduce the preview. Neither inspect nor an override rewrites the drawing.",
        language: "sh",
        code: `sumi inspect bezier.svgx '{"op":"move","stableKey":"#arch","where":"top","by":{"x":0,"y":-2}}'
sumi verify bezier.svgx --set rise=10
sumi render bezier.svgx --set rise=10 --output raised.svg`,
        example: "bezier",
      },
      {
        title: "Units",
        text: "The definition is 2 units wide. A parent doubles it on a centimeter canvas. The placed width is 40 mm. Read local coordinates to change the source and placed coordinates to compare the result.",
        code: `const scene = Scene(
  <SVG size={[10, 4]} unit="cm">
    <g transform={Scale(2)}><path id="line" d="M1 1H3" /></g>
  </SVG>,
)
scene.localBounds("#line").width                      // 2
scene.path("#line", { space: "local" }).bounds().width // 2
scene.path("#line").bounds().width                   // 40`,
      },
      {
        title: "Check the Output",
        text: "Check which rules ran. A successful verify with no Checks gives no evidence about spacing. Compare the two SVGs. Under diff.moved, #crown has dy = -2. Each tick has its own ID so diff can match it across both drawings. Use a browser for unresolved text bounds.",
        language: "sh",
        code: "sumi render bezier.svgx --output original.svg\nsumi diff original.svg raised.svg",
      },
    ],
  },
  {
    name: "agents",
    resources: [
      {
        name: "Download the Sumi skill",
        href: "/skills/sumi.tar.gz",
        text: "Extract the complete sumi/ folder into your agent’s skills directory. Keep references/ and examples/ beside SKILL.md. The npm package includes the same folder under skills/sumi/.",
      },
      { name: "llms.txt", href: "/llms.txt", text: "Find a guide or an example by task." },
      { name: "llms-full.txt", href: "/llms-full.txt", text: "Read the guides, API and example sources offline." },
    ],
    title: "Agents",
    summary: "Install the skill, connect via MCP and inspect a drawing.",
    sections: [
      {
        title: "Check a Shared Edit",
        text: "In the skill’s examples directory, open crown.svgx. Ask an agent to move only the lower tip down 2 mm. Both arches share Rise, so the agent should explain the effect on the upper arch before it proposes any change. If both may move, try Rise = 6 and check all four feet.",
      },
      {
        title: "Choose a Task",
        text: "Ask for an observable result. For example, raise the crown in bezier.svgx by 2 mm. Keep both feet fixed, preserve the stroke color and report the before and after bounds. The agent can test a Rise override before it edits any source.",
      },
      {
        title: "Use the Library",
        text: "Let SVG align the label. Let Sumi find its position even inside a custom helper. Keep the choice of which ticks to label in the drawing. This labels the interior major marks.",
        code: `const labels = Ruler(100, 1, 10).major.slice(1, -1)
const label = (x: number) => <text x={x} y={8} text-anchor="middle">{x}</text>

<SVG size={[100, 12]} font-size={4}>{labels.map(label)}</SVG>`,
      },
      {
        title: "Connect a Host",
        text: "Start the MCP server over standard input and output in an authorized workspace. Call the inspect tool with a structured query. This measures a point without changing the drawing. The CLI accepts the same query as a single JSON argument.",
        language: "sh",
        code: "sumi mcp",
      },
      {
        title: "Inspect a Point",
        text: "Pass these arguments to inspect with the Bézier example in the working directory. Read result.location.point. The crown starts at (70, 16) mm.",
        language: "json",
        code: '{"input":"bezier.svgx","query":{"op":"at","stableKey":"#arch","where":"top"}}',
      },
    ],
  },
]
