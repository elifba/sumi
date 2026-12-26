import { Canvas, matrix, param, SVG } from "@elifba/sumi"
import { builtin, check } from "@elifba/sumi/audit"

const sheet = Canvas({ width: 50, height: 30 })
const fit = check({
  id: "fit",
  scope: "matrix",
  title: "Match the tab and slot",
  run(cells) {
    const [front, back] = cells
    const tab = front?.scene.select("#tab")[0]?.geometryBounds
    const slot = back?.scene.select("#slot")[0]?.geometryBounds
    if (!tab || !slot) throw new Error("Missing part.")
    const gap = slot.width - tab.width
    return {
      status: gap >= 0 ? "pass" : "fail",
      targets: ["front#tab", "back#slot"],
      measured: { value: gap, unit: "mm" },
      detail: "Slot width minus tab width.",
      ...(gap < 0 && { suggest: [{ label: "Fit the tab to the slot", patch: { params: { width: slot.width } } }] }),
    }
  },
})

export default matrix({
  kind: "assembly",
  params: { width: param.mm(10, [1, 20]) },
  policy: builtin.print.extend({ add: [fit] }),
  drawings: {
    front: ({ width }) => (
      <SVG canvas={sheet}>
        <rect id="tab" x={5} y={5} width={width} height={5} />
      </SVG>
    ),
    back: () => (
      <SVG canvas={sheet}>
        <rect id="slot" x={5} y={5} width={9} height={5} />
      </SVG>
    ),
  },
})
