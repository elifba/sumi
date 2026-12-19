import type { SnapshotNode } from "../scene/schema.js";

type Point = { x: number; y: number };
export type Motion = {
  shift?: Point;
  distance: number;
  topology: boolean;
  deformed: boolean;
};

export function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-12;
}

function shift(motion: Motion, x: number, y: number): void {
  if (!motion.shift) motion.shift = { x, y };
  else if (!near(motion.shift.x, x) || !near(motion.shift.y, y)) motion.deformed = true;
}

export function include(motion: Motion, child: Motion): void {
  motion.distance = Math.max(motion.distance, child.distance);
  motion.topology ||= child.topology;
  motion.deformed ||= child.deformed;
  if (child.shift) shift(motion, child.shift.x, child.shift.y);
}

export function measurable(node: SnapshotNode): boolean {
  if (node.bboxKind.geometry === "unknown" || node.conservative) return false;
  if (node.strokeWidthLocked && node.strokeWidthMm === undefined) return false;
  switch (node.tag) {
    case "rect":
      return node.pointsMm.length === 4 || node.pointsMm.length === 6;
    case "circle":
    case "ellipse":
      return node.pointsMm.length === 3;
    case "line":
      return node.pointsMm.length === 2;
    case "polygon":
    case "polyline":
      return node.pointsMm.length >= 2;
    case "path":
      return !node.geometryBboxMm || !!node.segments?.length;
    case "text":
    case "tspan":
    case "use":
      return node.pointsMm.length === 1;
    default:
      return node.tag === "g" || node.tag === "svg" || node.tag === "symbol";
  }
}

export function compare(a: SnapshotNode, b: SnapshotNode): Motion {
  const motion: Motion = {
    distance: 0,
    topology:
      a.tag !== b.tag ||
      a.text !== b.text ||
      a.href !== b.href ||
      a.pointsMm.length !== b.pointsMm.length ||
      a.segments?.length !== b.segments?.length,
    deformed: false,
  };
  function point(first: Point, last: Point, vector = false) {
    const x = last.x - first.x,
      y = last.y - first.y;
    motion.distance = Math.max(motion.distance, Math.hypot(x, y));
    if (vector) motion.deformed ||= x !== 0 || y !== 0;
    else shift(motion, x, y);
  }
  for (const [i, p] of a.pointsMm.entries()) {
    const q = b.pointsMm[i];
    if (q) point(p, q);
  }
  for (const [i, p] of (a.segments ?? []).entries()) {
    const q = b.segments?.[i];
    if (!q) break;
    motion.topology ||=
      p.command !== q.command || p.start !== q.start || p.arc?.large !== q.arc?.large || p.arc?.sweep !== q.arc?.sweep;
    point(p.fromMm, q.fromMm);
    point(p.toMm, q.toMm);
    if (p.bezier && q.bezier) {
      point(p.bezier.firstMm, q.bezier.firstMm);
      point(p.bezier.lastMm, q.bezier.lastMm);
    }
    if (p.arc && q.arc) {
      point(p.arc.centerMm, q.arc.centerMm);
      point(p.arc.uMm, q.arc.uMm, true);
      point(p.arc.vMm, q.arc.vMm, true);
    }
  }
  if (a.tag === "text" || a.tag === "tspan") {
    const prev = a.geometryBboxMm,
      next = b.geometryBboxMm;
    if (prev && next) {
      point(prev, next);
      point({ x: prev.x + prev.w, y: prev.y + prev.h }, { x: next.x + next.w, y: next.y + next.h });
    } else if (prev !== next) motion.topology = true;
    for (const key of ["font-family", "font-size", "font-weight", "letter-spacing", "text-anchor"])
      if (a.style[key] !== b.style[key]) motion.topology = true;
  }
  if (a.strokeWidthLocked || b.strokeWidthLocked) {
    if (a.strokeWidthMm !== b.strokeWidthMm) {
      motion.deformed = true;
      motion.distance = Math.max(motion.distance, Math.abs((b.strokeWidthMm ?? 0) - (a.strokeWidthMm ?? 0)));
    }
  }
  return motion;
}
