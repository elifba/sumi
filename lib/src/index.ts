import { preRender, type Document, type PreRender } from "./core/index.js";
import { canvasOf } from "./component/index.js";
import { inspectScene as measure, type Scene } from "./scene/index.js";
import type { Canvas } from "./canvas/index.js";

export * from "./core/index.js";
export * from "./geometry/index.js";
export * from "./matrix/index.js";
export * from "./canvas/index.js";
export * from "./component/index.js";
export * from "./scene/index.js";

export function inspectScene(input: Document | PreRender, canvas?: Canvas): Scene {
  const tree = "root" in input ? input : preRender(input);
  return measure(tree, canvas ?? canvasOf(tree.original));
}
