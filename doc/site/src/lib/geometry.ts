export const samples = {
  dial: `const pivot = { x: 70, y: 70 }
const angle = M.lerpAngle(300, 60, 0.5) - 90
const tip = G.line(pivot, { length: 54, angle }).to  // { x: 70, y: 16 }`,
  arch: `const arch = G.path({ x: 12, y: 75 })
  .cubic({ x: 12, y: 7 }, { x: 128, y: 7 }, { x: 128, y: 75 })
const { path, node } = arch.insert(arch.top(), { select: true })
const raised = path.move(node, place.Y(node.point, -12))
const crown = raised.node(node).point  // { x: 70, y: 12 }`,
  locations: `const stroke = G.path({ x: 0, y: 0 }).quadratic({ x: 2, y: 0 }, { x: 10, y: 0 })
stroke.at({ t: 0.5 }).point.x         // 3.5
stroke.at({ fraction: 0.5 }).point.x  // about 5
stroke.at({ distance: 7 }).point.x    // about 7`,
  edits: `const pin = arch.top()
const pulled = arch.pull(pin, place.Y(pin.point, -12))
const tilted = raised.control(node, "out", { x: 94, y: 16 }, { mode: "smooth" })`,
  fit: `const box = { x: 10, y: 8, width: 36, height: 24 }
const inner = G.inset(box, 2)
const map = G.fit(raised.bounds(), inner)
const fitted = raised.transform(map)
const mark = G.apply(map, crown)
const gap = G.distance(mark, fitted.top().point)
const aligned = M.zero(gap, 0.001)`,
  placements: `const sheet = (
  <SVG size={[140, 168]}>
    <Path id="arch" d={raised} fill="none" stroke="black" />
    <use id="copy" href="#arch" transform={Rotate(180, { x: 70, y: 84 })} />
  </SVG>
)
const scene = Scene(sheet)
const a = scene.path("#arch").top()
const b = scene.path("#copy/#arch").at({ corresponding: a })
const { distance, angle: mismatch, turn } = G.contact(a, b)`,
  preview: `const preview = scene.inspectPath({
  op: "move", stableKey: "#arch", where: "top", byMm: { x: 0, y: -2 }
})
if (preview.op === "move") {
  preview.affected  // ["#arch", "#copy/#arch"]
  preview.afterBoundsMm.y // 10
}`,
}
