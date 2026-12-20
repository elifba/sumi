import drawing from "./pacman.js"
import sheet from "./copperplate.js"
import label from "./label.js"
import { solveHandle } from "moyo/matrix"
import { exportSVG, preRender } from "moyo/core"
import { canvasOf } from "moyo/component"
import { hashes, inspectScene } from "moyo/scene"
import { diff } from "moyo/audit"
import { decodeScene, decodeDiff, type SceneSnapshot, type SemanticDiff } from "moyo/wire"

export { decompile } from "moyo/derender"
export { exportProof } from "moyo/export"
import { exportPNG } from "moyo/export"
export const face = () => exportPNG(drawing)
export const thumbnail = () => exportPNG(sheet(), { height: 48 })
export { decodeVariant, decodeFeedback, decodeOverlay, decodeAttention } from "moyo/wire"
export { roundtrip, rejected } from "./imports.js"
export const svg = exportSVG(drawing)
export const preview = solveHandle(
  { drawing: label, revision: "r1" },
  "side",
  { x: 100, y: 5 },
  { ptrMm: { x: 5, y: 5 }, params: { paper: "a6", landscape: false, position: "left" } },
)
const document = sheet()
const guide = preRender(document)
export const copperplate = exportSVG(document)
export const guideHashes = hashes(guide, canvasOf(guide.original))
const scene = inspectScene(guide, canvasOf(guide.original))
export const inventory = scene.inventory()
export const snapshot: SceneSnapshot = decodeScene(JSON.parse(JSON.stringify(scene.snapshot())))
const filled = preRender(sheet({}, { profile: "filled" }))
const comparison = diff(
  { snapshot, provenance: null },
  { snapshot: inspectScene(filled, canvasOf(filled.original)).snapshot(), provenance: null },
)
export const changes: SemanticDiff = decodeDiff(JSON.parse(JSON.stringify(comparison)))
const tree = preRender(drawing)
export const digests = hashes(tree, canvasOf(tree.original))
export const gaps = inspectScene(tree, canvasOf(tree.original)).distance("#dot-1", "#dot-2")
export const location = tree.ids.get("dot-2")?.meta.source
