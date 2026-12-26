import { equal } from "../../math/index.js"
import { typography } from "#vocabulary"
import type { SnapshotNode } from "../../scene/schema.js"

type Point = { x: number; y: number }
export type Motion = {
  shift?: Point
  distance: number
  topology: boolean
  deformed: boolean
}

export function near(a: number, b: number): boolean {
  return equal(a, b, 1e-12)
}

function shift(motion: Motion, x: number, y: number): void {
  if (!motion.shift) motion.shift = { x, y }
  else if (!near(motion.shift.x, x) || !near(motion.shift.y, y)) motion.deformed = true
}

export function include(motion: Motion, child: Motion): void {
  motion.distance = Math.max(motion.distance, child.distance)
  motion.topology ||= child.topology
  motion.deformed ||= child.deformed
  if (child.shift) shift(motion, child.shift.x, child.shift.y)
}

export function measurable(node: SnapshotNode): boolean {
  if (node.boundsKind.geometry === "unknown" || node.conservative) return false
  if (node.strokeWidthLocked && node.strokeWidth === undefined) return false
  switch (node.tag) {
    case "rect":
      return node.points.length === 4 || node.points.length === 6
    case "circle":
    case "ellipse":
      return node.points.length === 3
    case "line":
      return node.points.length === 2
    case "polygon":
    case "polyline":
      return node.points.length >= 2
    case "path":
      return !node.geometryBounds || !!node.segments?.length
    case "text":
    case "tspan":
    case "use":
      return node.points.length === 1
    default:
      return node.tag === "g" || node.tag === "svg" || node.tag === "symbol"
  }
}

export function compare(a: SnapshotNode, b: SnapshotNode): Motion {
  const motion: Motion = {
    distance: 0,
    topology:
      a.tag !== b.tag ||
      a.text !== b.text ||
      a.href !== b.href ||
      a.points.length !== b.points.length ||
      a.segments?.length !== b.segments?.length,
    deformed: false,
  }
  function point(first: Point, last: Point, vector = false) {
    const x = last.x - first.x,
      y = last.y - first.y
    motion.distance = Math.max(motion.distance, Math.hypot(x, y))
    if (vector) motion.deformed ||= !near(x, 0) || !near(y, 0)
    else shift(motion, x, y)
  }
  for (const [i, p] of a.points.entries()) {
    const q = b.points[i]
    if (q) point(p, q)
  }
  for (const [i, p] of (a.segments ?? []).entries()) {
    const q = b.segments?.[i]
    if (!q) break
    motion.topology ||=
      p.command !== q.command || p.start !== q.start || p.arc?.large !== q.arc?.large || p.arc?.sweep !== q.arc?.sweep
    point(p.from, q.from)
    point(p.to, q.to)
    if (p.bezier && q.bezier) {
      point(p.bezier.first, q.bezier.first)
      point(p.bezier.last, q.bezier.last)
    }
    if (p.arc && q.arc) {
      point(p.arc.center, q.arc.center)
      point(p.arc.u, q.arc.u, true)
      point(p.arc.v, q.arc.v, true)
    }
  }
  if (a.tag === "text" || a.tag === "tspan") {
    const prev = a.geometryBounds,
      next = b.geometryBounds
    if (prev && next) {
      point(prev, next)
      point({ x: prev.x + prev.width, y: prev.y + prev.height }, { x: next.x + next.width, y: next.y + next.height })
    } else if (prev !== next) motion.topology = true
    for (const key of typography) if (a.style[key] !== b.style[key]) motion.topology = true
  }
  if (a.strokeWidthLocked || b.strokeWidthLocked) {
    if (a.strokeWidth !== b.strokeWidth) {
      motion.deformed = true
      motion.distance = Math.max(motion.distance, Math.abs((b.strokeWidth ?? 0) - (a.strokeWidth ?? 0)))
    }
  }
  return motion
}
