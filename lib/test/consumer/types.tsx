import type { Document } from "@elifba/sumi/core"
import label from "./label.js"
import { axis, matrix, param, type Axis, type ExpandedAxis } from "@elifba/sumi/matrix"

label({ position: "right", landscape: true, paper: "a4" })
// @ts-expect-error The default must be one of the declared choices.
param.enum("top", ["left", "right"])
// @ts-expect-error Render overrides retain the literal choices.
label({ position: "top" })
// @ts-expect-error Boolean overrides use JSON booleans.
label({ landscape: "false" })

const marks: Document = <g>{[false, null, <circle r={4} />]}</g>
void marks
// @ts-expect-error Intrinsic tags must reject misspelled identifier attributes.
;<circle raduis={4} />
// @ts-expect-error Numeric lengths cannot contain arbitrary strings.
;<rect width="wide" />

import { SVG, mm, color, int, Style, percent, Tile, Path, Repeat, choice } from "@elifba/sumi"
import * as G from "@elifba/sumi/geometry"
import { steps } from "@elifba/sumi/math"
import { Scene } from "@elifba/sumi/scene"
import type { Proof } from "@elifba/sumi/export"
void (undefined as Proof | undefined)

const positions: Axis<"left" | "right"> = axis(["left"], { candidates: ["right"] })
const expanded: ExpandedAxis | undefined = matrix({ drawing: label, axes: { position: positions } }).expand().axes
  .position
void expanded?.origin
const transform: G.Affine = G.translate(1, 2)
void Scene(
  <SVG size={10}>
    <g transform={transform} />
  </SVG>,
)
const arch: Path = G.path({ x: 0, y: 8 }).quadratic({ x: 5, y: 0 }, { x: 10, y: 8 })
const { path, node } = arch.insert(arch.top(), { select: true })
const contours: Document = <Path d={[arch, path.move(node, { x: 5, y: 2 })]} stroke="black" />
void contours
void steps(0, 20, 5)
// @ts-expect-error A path has exactly one source of geometry.
;<Path d={arch} lines={[]} />
// @ts-expect-error The intrinsic SVG element accepts path text.
;<path d={arch} />
const dial = SVG(
  {
    params: { unit: mm(3), count: int(4), side: choice("left", "right") },
    size: (p) => [p.unit * p.count, 20],
    style: { stroke: color("red"), opacity: percent(25) },
  },
  (p, s, { stroke }) => {
    // @ts-expect-error Counts cannot bind geometric widths.
    void stroke.count
    // @ts-expect-error Style references cannot drive geometry.
    const wrong = <circle r={s.opacity} />
    void wrong
    return (
      <>
        <Style rules={{ ".led": s }} />
        <Tile.X def="led" n={p.count} d={p.unit} opacity={({ col }) => (col === 1 ? 1 : 0.2)}>
          <circle class="led" r={1} />
        </Tile.X>
        <Tile width={18} ny={2} d={[4, 5]} href="#led" />
        <Repeat.Y span={20} gap={1} size="auto">
          {(i) => <circle r={i + 1} />}
        </Repeat.Y>
        <Repeat nx={2} ny={3}>
          {(x, y) => <rect x={x} y={y} width={1} height={1} />}
        </Repeat>
        <Path lines={[]} stroke-width={stroke.unit} />
      </>
    )
  },
)
dial({ side: "left" }, { style: { stroke: "blue" } })
// @ts-expect-error Choices retain their literal values.
dial({ side: "top" })
// @ts-expect-error Color edits require a string.
dial({}, { style: { stroke: 4 } })
