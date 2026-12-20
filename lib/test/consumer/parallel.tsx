import { Canvas, Paper, SVG, axis, drawing, matrix, param } from "@roktas/sumi"

const pen = drawing({
  params: {
    nib: param.mm(4.5, [1.5, 6]),
    paper: param.paper(Paper.a4, [Paper.a4, Paper.a5, Paper.a6]),
    slant: param.deg(78, [65, 85]),
    slantStep: param.mm(6, [2, 14]),
  },
  profiles: { outlined: {}, filled: { ".band": { fill: "#dbeafe" } } },
  render({ nib, paper, slantStep, slant }) {
    return (
      <SVG canvas={Canvas(paper)}>
        <rect
          class="band"
          id="band"
          x={10}
          y={10}
          width={nib}
          height={slantStep}
          fill="none"
          stroke="black"
          transform={`rotate(${90 - slant} 10 10)`}
        />
      </SVG>
    )
  },
})

export default matrix({
  drawing: pen,
  axes: {
    nib: axis([3, 3.8, 4.5, 6], { candidates: [2] }),
    paper: ["a4", "a5", "a6"],
    profile: ["outlined", "filled"],
  },
  rules: (rule) => [
    rule("thin-nib-clearance", {
      title: "Thin nibs",
      intent: "Set slant spacing to 2.2 times the nib width at 80 degrees.",
      when: ({ nib }) => nib <= 3.8,
      apply: ({ nib }) => ({ params: { slantStep: nib * 2.2, slant: 80 } }),
    }),
  ],
  exclude: ({ nib, paper }) => nib === 6 && paper === "a6",
})
