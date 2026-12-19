import drawing from "./pacman.js";
import sheet from "./copperplate.js";
import { exportSVG, preRender } from "moyo/core";
import { canvasOf } from "moyo/component";
import { hashes } from "moyo/scene";

export { decompile } from "moyo/derender";
export { roundtrip, rejected } from "./imports.js";
export const svg = exportSVG(drawing);
const document = sheet.render();
const guide = preRender(document);
export const copperplate = exportSVG(document);
export const guideHashes = hashes(guide, canvasOf(guide.original));
const tree = preRender(drawing);
export const digests = hashes(tree, canvasOf(tree.original));
export const location = tree.ids.get("dot-2")?.meta.source;
