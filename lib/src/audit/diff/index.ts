import { canonical, type JSONValue } from "../../core/codec.js"
import type { Provenance } from "../../matrix/schema.js"
import { typography } from "#vocabulary"
import type { SceneSnapshot, SnapshotNode } from "../../scene/schema.js"
import { trimSize } from "../../scene/transform.js"
import { compare, include, measurable, near, type Motion } from "./motion.js"
import { type LockViolation, type SemanticDiff } from "./schema.js"

export type Side = Readonly<{ snapshot: SceneSnapshot; provenance: Provenance | null }>
type Options = { mode?: SemanticDiff["mode"]; locks?: readonly string[] }
type Match = {
  motion: Motion
  ambiguous: boolean
  missing: boolean
  incomplete: boolean
}

export class BaselineError extends Error {
  readonly code = "missing-baseline"
  override readonly name = "BaselineError"
  constructor(target: string) {
    super("Missing baseline evidence for " + target + ".")
  }
}

function index({ snapshot, provenance }: Side) {
  for (const key of ["sourceSha256", "inputsSha256"] as const) {
    if (provenance && snapshot[key] !== undefined && snapshot[key] !== provenance[key])
      throw new TypeError("Mismatched " + key + ".")
  }
  const nodes = new Map<string, SnapshotNode>()
  const children = new Map<string, string[]>()
  const counts = new Map<string, number>()
  for (const node of snapshot.nodes) {
    nodes.set(node.stableKey, node)
    children.set(node.stableKey, [])
    if (node.parent) children.get(node.parent)?.push(node.stableKey)
    if (!node.id) {
      const group = family(node)
      counts.set(group, (counts.get(group) ?? 0) + 1)
    }
  }
  return {
    nodes,
    children,
    counts,
    provenance,
    variantId: provenance && "variantId" in provenance ? provenance.variantId : undefined,
  }
}
type Index = ReturnType<typeof index>

function family(node: SnapshotNode) {
  return node.parent + "/" + node.tag
}

function matches(a: Index, b: Index) {
  const pairs = new Map<string, Match>()
  const siblings = new Map<string, Motion>()
  for (const [key, prev] of a.nodes) {
    const next = b.nodes.get(key)
    if (!next) continue
    const missing = !measurable(prev)
    const incomplete = !measurable(next)
    pairs.set(key, {
      motion: missing || incomplete ? { distance: 0, topology: false, deformed: false } : compare(prev, next),
      ambiguous: false,
      missing,
      incomplete,
    })
  }
  // Aggregate in reverse document order so a Lock covers every descendant, including named children.
  for (const [key, pair] of Array.from(pairs).toReversed()) {
    const before = a.children.get(key) ?? []
    const after = b.children.get(key) ?? []
    pair.motion.topology ||= before.length !== after.length || before.some((child, i) => child !== after[i])
    for (const child of before) {
      const match = pairs.get(child)
      if (!match) continue
      include(pair.motion, match.motion)
      pair.missing ||= match.missing
      pair.incomplete ||= match.incomplete
    }
    const node = a.nodes.get(key)
    if (node && !node.id && (a.counts.get(family(node)) ?? 0) > 1) {
      const group = family(node)
      const motion = siblings.get(group)
      if (motion) include(motion, pair.motion)
      else siblings.set(group, { ...pair.motion })
    }
  }
  // A common translation preserves relative positions. A reused index alone cannot identify a changed sibling.
  for (const [key, pair] of pairs) {
    const node = a.nodes.get(key)
    if (!node) continue
    const group = family(node)
    const motion = siblings.get(group)
    if (
      !node.id &&
      (a.counts.get(group) !== b.counts.get(group) ||
        (motion && (motion.topology || motion.deformed) && (pair.motion.topology || !near(pair.motion.distance, 0))))
    )
      pair.ambiguous = true
    if (node.parent && key.startsWith(node.parent + "/") && pairs.get(node.parent)?.ambiguous) pair.ambiguous = true
  }
  return pairs
}

function guard(
  target: string,
  a: Index,
  b: Index,
  pairs: Map<string, Match>,
): LockViolation["reason"] | "incomplete" | undefined {
  const split = target.search(/[#/]/)
  const scope = split < 0 ? target : target.slice(0, split)
  if (!target || !a.provenance || (scope && a.variantId !== scope)) throw new BaselineError(target)
  if (scope && b.variantId !== scope) {
    if (!b.provenance) return "incomplete"
    throw new TypeError("Expected the same Matrix cell on both sides.")
  }
  if (split < 0) {
    if (!b.provenance) return "incomplete"
    if (a.provenance.geometryHash !== b.provenance.geometryHash) return "geometry-changed"
    if (a.provenance.styleHash !== b.provenance.styleHash) return "style-changed"
    return
  }
  const key = target.slice(split)
  const prev = a.nodes.get(key)
  const pair = pairs.get(key)
  if (!prev || pair?.missing) throw new BaselineError(target)
  if (!pair || pair.motion.topology) {
    // A removed subtree has no matched descendants to carry missing baseline evidence.
    const subtree = new Set([key])
    for (const member of subtree) {
      const node = a.nodes.get(member)
      if (!node || !measurable(node)) throw new BaselineError(target)
      for (const child of a.children.get(member) ?? []) subtree.add(child)
    }
  }
  if (!pair) return !prev.id && b.counts.has(family(prev)) ? "ambiguous" : "removed"
  if (pair.ambiguous) return "ambiguous"
  if (pair.motion.topology) return "geometry-changed"
  if (pair.motion.distance > 0.01 && !near(pair.motion.distance, 0.01))
    return pair.motion.deformed ? "geometry-changed" : "moved"
  if (pair.incomplete) return "incomplete"
}

function isJSONValue(value: unknown): value is JSONValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true
  if (typeof value === "number") return Number.isFinite(value)
  if (Array.isArray(value)) return value.every(isJSONValue)
  if (typeof value === "object") return Object.values(value).every(isJSONValue)
  return false
}

function parseResource(raw: string): { geometry: string; styles: string } | undefined {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      Object.hasOwn(parsed, "geometry") &&
      Object.hasOwn(parsed, "styles")
    ) {
      const record: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(parsed)) record[k] = v
      const geometry = record.geometry
      const styles = record.styles
      if (isJSONValue(geometry) && isJSONValue(styles))
        return { geometry: canonical(geometry), styles: canonical(styles) }
    }
  } catch {
    return undefined
  }
  return undefined
}

function paint(node: SnapshotNode) {
  return {
    stroke: node.style.stroke ?? null,
    fill: node.style.fill ?? null,
    strokeWidth: node.strokeWidth ?? null,
  }
}

function evaluate(a: Index, b: Index, pairs: Map<string, Match>, locks: readonly string[]) {
  const lockViolations: LockViolation[] = []
  let incomplete = false
  for (const target of new Set(locks)) {
    const reason = guard(target, a, b, pairs)
    if (reason === "incomplete") incomplete = true
    else if (reason) lockViolations.push({ target, reason })
  }
  return { lockViolations, incomplete }
}

export function checkLocks(previous: Side, next: Side, locks: readonly string[]) {
  const a = index(previous),
    b = index(next)
  return evaluate(a, b, matches(a, b), locks)
}

export function diff(previous: Side, next: Side, { mode = "baseline", locks = [] }: Options = {}): SemanticDiff {
  const a = index(previous),
    b = index(next)
  const pairs = matches(a, b)
  const { lockViolations, incomplete: partial } = evaluate(a, b, pairs, locks)
  let incomplete = partial
  const first = trimSize(previous.snapshot.canvas),
    last = trimSize(next.snapshot.canvas)
  const sizeDiff = !near(first.width, last.width) || !near(first.height, last.height)
  const moved = [],
    geometryChanged = [],
    styleOnlyChanged = [],
    added = [],
    removed = [],
    unchanged = [],
    unresolved = []
  const hashed = !!a.provenance && !!b.provenance
  const geometryDrift = hashed && a.provenance?.geometryHash !== b.provenance?.geometryHash
  const styleDrift = hashed && a.provenance?.styleHash !== b.provenance?.styleHash
  let geometry = sizeDiff
  let style = false
  for (const [stableKey, prev] of a.nodes) {
    const current = b.nodes.get(stableKey)
    const pair = pairs.get(stableKey)
    const beforeBounds = prev.geometryBounds
    if (!current || !pair) {
      removed.push({ stableKey, beforeBounds, afterBounds: null })
      continue
    }
    const afterBounds = current.geometryBounds
    const delta = { stableKey, beforeBounds, afterBounds }
    const { motion, missing, ambiguous } = pair
    let missingPaint = false
    let missingResource = false
    let resourceGeometryChanged = false
    let resourceStyleChanged = false
    const resourceDetails: string[] = []
    for (const key of ["mask", "clip-path"] as const) {
      const aRef = prev.style[key] && prev.style[key] !== "none" ? prev.style[key] : null
      const bRef = current.style[key] && current.style[key] !== "none" ? current.style[key] : null
      if (!aRef && !bRef) continue
      const label = key === "mask" ? "Mask changed." : "Clip path changed."
      if (!aRef || !bRef) {
        resourceGeometryChanged = true
        resourceStyleChanged = true
        resourceDetails.push(label)
        continue
      }
      const left = previous.snapshot.resources?.[aRef]
      const right = next.snapshot.resources?.[bRef]
      if (left === undefined || right === undefined) {
        missingResource = true
        continue
      }
      if (left === right) continue
      const aRes = parseResource(left)
      const bRes = parseResource(right)
      if (aRes && bRes) {
        if (aRes.geometry !== bRes.geometry) {
          resourceGeometryChanged = true
          resourceDetails.push(label)
        }
        if (aRes.styles !== bRes.styles) resourceStyleChanged = true
      } else {
        resourceGeometryChanged = true
        resourceDetails.push(label)
      }
    }
    const changed = [...Object.keys(prev.style), ...Object.keys(current.style)].some((key) => {
      if (typography.has(key) || key === "mask" || key === "clip-path") return false
      const value = prev.style[key]
      if (current.style[key] !== value) return true
      if (!value?.startsWith("url(#") || (key !== "fill" && key !== "stroke")) return false
      const left = previous.snapshot.paintServers?.[value]
      const right = next.snapshot.paintServers?.[value]
      if (left === undefined || right === undefined) {
        missingPaint = true
        return false
      }
      return left !== right
    })
    const styleChanged = changed || resourceStyleChanged
    style ||= styleChanged
    if (missing || ambiguous || pair.incomplete) {
      unresolved.push({ ...delta, detail: ambiguous ? "Ambiguous occurrence." : "Missing geometry." })
      continue
    }
    const styleNote = styleChanged ? "Style also changed." : ""
    if (motion.topology || motion.deformed || resourceGeometryChanged) {
      geometry = true
      const reason = [
        motion.topology ? "Topology changed." : motion.deformed ? "Shape changed." : "",
        ...resourceDetails,
        styleNote,
      ]
        .filter(Boolean)
        .join(" ")
      geometryChanged.push({
        ...delta,
        dw: (afterBounds?.width ?? 0) - (beforeBounds?.width ?? 0),
        dh: (afterBounds?.height ?? 0) - (beforeBounds?.height ?? 0),
        detail: reason,
      })
    } else if (!near(motion.distance, 0) && motion.shift) {
      geometry = true
      moved.push({ ...delta, dx: motion.shift.x, dy: motion.shift.y, ...(styleNote && { detail: styleNote }) })
    } else if (styleChanged) styleOnlyChanged.push({ ...delta, before: paint(prev), after: paint(current) })
    else if (missingPaint && (styleDrift || !hashed))
      unresolved.push({ ...delta, detail: "Missing paint server evidence." })
    else if (missingResource && (geometryDrift || styleDrift || !hashed))
      unresolved.push({ ...delta, detail: "Missing clip or mask evidence." })
    else unchanged.push(delta)
  }
  for (const [stableKey, node] of b.nodes)
    if (!a.nodes.has(stableKey)) added.push({ stableKey, beforeBounds: null, afterBounds: node.geometryBounds })
  geometry ||= !!(added.length || removed.length)
  if ((!geometry && geometryDrift) || (!style && styleDrift && !added.length && !removed.length)) {
    const root = unchanged[0]
    if (root && root.stableKey === previous.snapshot.nodes[0]?.stableKey) {
      unchanged.shift()
      unresolved.unshift({ ...root, detail: "Document digest changed outside the measured occurrences." })
    }
    incomplete = true
  }
  geometry ||= geometryDrift
  style ||= styleDrift
  incomplete ||= !!unresolved.length
  const verdict = lockViolations.length
    ? "lock-violation"
    : incomplete
      ? "incomplete"
      : geometry
        ? "geometry-changed"
        : style
          ? "style-only"
          : "identical"
  return {
    schemaVersion: "sumi.diff/1",
    unit: "mm",
    mode,
    verdict,
    sizeDiff,
    lockViolations,
    ...((geometry || !incomplete) && { sameGeometry: !geometry }),
    ...((style || !incomplete) && { sameStyle: !style }),
    moved,
    geometryChanged,
    styleOnlyChanged,
    added,
    removed,
    unchanged,
    unresolved,
  }
}
