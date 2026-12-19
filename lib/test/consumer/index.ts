import drawing from "./pacman.js";
import { exportSVG, preRender } from "moyo/core";
import { canvasOf } from "moyo/component";
import { hashes } from "moyo/scene";

export const svg = exportSVG(drawing);
const tree = preRender(drawing);
export const digests = hashes(tree, canvasOf(tree.original));
export const location = tree.ids.get("dot-2")?.meta.source;
