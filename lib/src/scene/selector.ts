import type { SceneNode } from "./measure.js";

export function matches(selector: string): (node: SceneNode) => boolean {
  if (/^\.[\w-]+$/.test(selector)) return (node) => node.class?.split(/\s+/).includes(selector.slice(1)) ?? false;
  if (/^#[\w.*-]+$/.test(selector)) {
    const pattern = new RegExp("^" + selector.slice(1).replaceAll(".", "\\.").replaceAll("*", ".*") + "$");
    return (node) => node.id !== undefined && pattern.test(node.id);
  }
  if (/^(?:#[\w.-]+)?(?:\/#?[\w.-]+(?:\[\d+\])?)+$/.test(selector)) return (node) => node.stableKey === selector;
  throw new TypeError("Invalid selector.");
}
