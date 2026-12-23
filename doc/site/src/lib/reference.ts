type Entry = [usage: string, description: string, example: string]
export const summaries = {
  "Set Up a Drawing": "Choose a canvas, set margins and organize layers and styles.",
  "Repeat and Reuse": "Place copies of a shape or vary each item in a row or grid.",
  "Measure and Place": "Find positions, draw guides and transform shapes.",
  "Define Parameters": "Choose units, set defaults and limit the values a drawing accepts.",
  "Generate Variants": "Combine parameter values and apply rules to a set of drawings.",
}
const groups: Record<keyof typeof summaries, Entry[]> = {
  "Set Up a Drawing": [
    [
      '<SVG size={[120, 80]} unit="px" />',
      "Set the canvas size and coordinate system. Call SVG with options and a function for a parametric Drawing.",
      "dots",
    ],
    [
      "Canvas({ width: 90, height: 60, margin: 5 })",
      "Calculate the paper, trim, bleed and inner box in one coordinate system.",
      "squared",
    ],
    ["Paper.a4.landscape()", "Start with a standard sheet and choose its orientation.", "squared"],
    ["Margin([4, 8])", "Expand vertical and horizontal margins into four sides, starting at the top.", "squared"],
    ['<Layer id="Guides" />', "Group related elements in a named layer.", "copperplate"],
    ['<Style rules={{ ".guide": { stroke: "blue" } }} />', "Apply presentation rules to matching elements.", "squared"],
    ['<XMLDecl standalone="no" />', "Put an XML declaration before the SVG root.", "copperplate"],
    ["<CDATA>one &amp; two</CDATA>", "Write literal character data inside an element.", "arc"],
    ["geometric(0.5)", "Mark a stroke width that affects geometry.", "squared"],
  ],
  "Repeat and Reuse": [
    [
      '<Tile.X span={240} size="auto" gap={8} def="dot"><circle r={6} /></Tile.X>',
      "Fill a horizontal row. Measure each dot and leave a gap between adjacent edges.",
      "dots",
    ],
    [
      'Tile.rows(106, [{ count: 1, dy: 26 }, { dy: 20 }], { fit: "complete" })',
      "Reserve 26 units for one row. Fill the remaining 80 units with four complete rows. Each block gives its start y and row count ny.",
      "arches",
    ],
    ['<Tile.Y n={5} d={12} href="#row" />', "Place a column of copies with a vertical step of 12.", "copperplate"],
    [
      '<Tile nx={4} ny={2} d={65} href="#logo" />',
      "Reuse one definition across a grid. Rows and columns start at 1. Give d a pair for unequal steps.",
      "logos",
    ],
    [
      "<Repeat n={4}>{i => <circle cx={10 * i} r={3} />}</Repeat>",
      "Call a function for each index. Use nx and ny for columns and rows.",
      "checkers",
    ],
    [
      "<Repeat.X n={4} d={10}>{i => <circle r={i + 1} />}</Repeat.X>",
      "Move horizontally between calls. Each call can draw a different shape.",
      "dots",
    ],
    ["<Repeat.Y n={4} d={10}>{i => <circle r={i + 1} />}</Repeat.Y>", "Move vertically between calls.", "copperplate"],
    ['def(<path id="leaf" d="M0 10Q10 10 10 0Q0 0 0 10" />)', "Place a reusable shape in the root defs.", "clover"],
  ],
  "Measure and Place": [
    [
      'Scene(<SVG size={60}><circle id="dot" r={4} /></SVG>).size("#dot")',
      "Measure a definition in source units. This circle is 8 units wide and 8 high.",
      "logos",
    ],
    [
      "M.lerpAngle(300, 60, 0.5)",
      "Move halfway along the shorter turn to reach 0°. M also interpolates numbers and generates steps.",
      "bearings",
    ],
    [
      "G.path(origin).cubic({ x: 0, y: 8 }, { x: 12, y: 8 }, { x: 12, y: 0 })",
      "Draw a cubic Bézier from the origin. Supply two controls and an endpoint.",
      "bezier",
    ],
    ["Grid(box, 6, 5)", "Divide a box into grid lines. Make every fifth line a major line.", "squared"],
    ["Ruler(100, 1, 10)", "Mark a span at regular intervals with a major mark every ten steps.", "ruler"],
    [
      "<Path d={G.path(origin).line({ x: 12, y: 8 })} />",
      "Use d for one path or an array of contours. Use line or lines for straight segments.",
      "bezier",
    ],
    ["<Hatch box={box} angle={35} step={6} />", "Fill a region with equally spaced parallel lines.", "hatch"],
    ["inset(box, 2)", "Move each edge inward by two units.", "squared"],
    ["anchors(box)", "Find the corners and center of a rectangle.", "arc"],
    ["place(origin, 8, 2)", "Offset a point. Use place.X or place.Y to change one coordinate.", "arc"],
    ["Translate(20, 10)", "Move an element. Use Translate.X or Translate.Y for one axis.", "logo"],
    ["Rotate(60, origin)", "Rotate by degrees about a point.", "snowflake"],
    ["Scale(2)", "Double both dimensions. Scale.X and Scale.Y change one dimension.", "logo"],
    ["Flip.X()", "Reverse the x coordinate. Flip.Y reverses the y coordinate.", "logo"],
    ["Skew.X(-15)", "Lean the top of a shape 15 degrees to the right. Use Skew.Y for the other axis.", "arch"],
    ["Align(origin, box)", "Translate the first point or box center to the second.", "weave"],
  ],
  "Define Parameters": [
    ["int(8, [0, 40])", "Accept whole numbers from 0 to 40. Start at 8.", "dots"],
    ["num(1.5)", "Accept a number without a unit.", "dots"],
    ["mm(6, [3, 12])", "Set a length in millimeters with an inclusive range.", "squared"],
    ["cm(2)", "Set a length in centimeters.", "squared"],
    ["inch(1)", "Set a length in inches.", "ruler"],
    ["px(16)", "Set a length in CSS pixels.", "dots"],
    ["pt(12)", "Set a length in points.", "ruler"],
    ["deg(55, [45, 65])", "Set an angle in degrees.", "copperplate"],
    ["rad(Math.PI / 2)", "Set an angle in radians.", "arc"],
    ["ratio(16, 9)", "Divide the first number by the second. The denominator must be nonzero.", "squared"],
    ["percent(75)", "Enter a percentage. The body receives 0.75.", "logos"],
    ["bool(true)", "Turn a feature on or off.", "dots"],
    ['choice("thin", "wide")', "Select one value. The first is the default.", "dots"],
    ['choices("red", "blue")', "Allow multiple selections. Start with the first value selected.", "dots"],
    ['paper("a4", "a5")', "Offer a choice of paper sizes.", "squared"],
    ['color("purple")', "Set a color by name or hexadecimal value.", "dots"],
    ['text("Title", [1, 20])', "Limit the length of a string. Check the fit separately.", "arc"],
    ['font("Georgia")', "Set the font family for text.", "arc"],
    ["point(10, 20)", "Specify a position by its x and y coordinates.", "arc"],
    ["vector(4, -2)", "Specify a displacement by its horizontal and vertical components.", "arc"],
    ["size(90, 60)", "Set width and height. One argument gives a square.", "squared"],
    ["rect(0, 0, 90, 60)", "Set the origin, width and height of a rectangle.", "squared"],
    ["range(10, 20)", "Pass two endpoints together.", "ruler"],
    ["margin(5, 10)", "Define adjustable margins using one to four lengths.", "squared"],
    ["list([2, 4, 8])", "Keep a sequence of numbers in order.", "dots"],
    ['param.enum("wide", ["thin", "wide"])', "Select a default independently of the order of options.", "dots"],
  ],
  "Generate Variants": [
    [
      "drawing({ params: { side: mm(10) }, render: p => <SVG size={p.side} /> })",
      "Define a callable Drawing with an explicit render function.",
      "squared",
    ],
    [
      "matrix({ drawing: dots, axes: { gap: [4, 8] } })",
      "Generate Variants from combinations of parameter values.",
      "dots",
    ],
    ["axis([4, 8], { candidates: [4, 6, 8] })", "Give an axis selected values and a wider set of candidates.", "dots"],
    [
      'rule("space", { intent: "Separate dots", apply: () => ({ params: { gap: 8 } }) })',
      "Adjust a Matrix row with a named Rule.",
      "dots",
    ],
  ],
}
export const reference = Object.entries(groups).flatMap(([task, items]) =>
  items.map(([usage, description, example]) => {
    const name = usage.match(/^<?[a-zA-Z]+(?:\.(?:[XY]|rows)\b)?/)![0].replace("<", "")
    return { task, name, usage, description, example }
  }),
)
