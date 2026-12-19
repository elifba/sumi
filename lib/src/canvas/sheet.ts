import type { Canvas } from "./index.js";

// SVG components and interactive renders share the original sheet, including its trim origin.
export const sheets = new WeakMap<object, Canvas>();
