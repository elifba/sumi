import { colors } from "../core/color.js"
import type { Result, SceneCheck } from "../matrix/check.js"
import type { Scene } from "../scene/index.js"
import { matches } from "../scene/selector.js"
import { standard, policy } from "./policy.js"

function report(
  status: Result["status"],
  targets: readonly string[],
  detail: string,
  value: number | null = null,
  unit = "mm",
): Result {
  return { status, targets, detail, measured: { value, unit } }
}

function limit(value: number, min = 0): number {
  if (!Number.isFinite(value) || value < min) throw new RangeError("Invalid Check threshold.")
  return value
}

function sheet(scene: Scene): string[] {
  return scene.nodes.slice(0, 1).map((node) => node.stableKey)
}

export function withinCanvas(box: "inner" | "trim" | "bleed" = "bleed"): SceneCheck {
  if (!["inner", "trim", "bleed"].includes(box)) throw new TypeError("Invalid canvas box.")
  return standard({
    id: "withinCanvas",
    scope: "scene",
    title: "Keep ink within " + box,
    thresholds: { box },
    run({ scene }) {
      const keys = sheet(scene)
      const [gap] = scene.clearance(keys, box, "ink")
      if (gap === "needs-dom" || gap === undefined) return report("needs-dom", keys, "Unknown ink bounds.")
      return report(gap === null || gap >= 0 ? "pass" : "fail", keys, "Signed ink clearance to " + box + ".", gap)
    },
  })
}

export function noFill(): SceneCheck {
  return standard({
    id: "noFill",
    scope: "scene",
    title: "Use outlines only",
    run({ scene }) {
      const filled = scene.ink().filter((item) => item.filled)
      const visible = new Set(scene.nodes.filter((node) => node.inkBounds).map((node) => node.stableKey))
      const known = filled.filter((item) => !item.clipped || visible.has(item.stableKey))
      const keys = filled.map((item) => item.stableKey)
      if (!known.length && filled.length) return report("needs-dom", keys, "Unknown clipped fill.", null, "marks")
      return report(known.length ? "fail" : "pass", keys, "Visible filled marks.", known.length, "marks")
    },
  })
}

export function duplicateSegments(max = 0): SceneCheck {
  if (!Number.isSafeInteger(max) || max < 0) throw new RangeError("Invalid duplicate limit.")
  return standard({
    id: "duplicateSegments",
    scope: "scene",
    title: "Limit duplicate segments",
    thresholds: { max },
    run({ scene }) {
      const count = scene.inventory().laser.duplicateSegments
      if (count === "incomplete") return report("needs-dom", sheet(scene), "Unknown cut paths.", null, "segments")
      return report(count <= max ? "pass" : "fail", sheet(scene), "Repeated cut segments.", count, "segments")
    },
  })
}

function bound(id: "minStroke" | "maxStroke" | "minMargin" | "maxTravel", value: number): SceneCheck {
  limit(value, id === "minMargin" ? -Infinity : 0)
  const isMin = id === "minMargin" || id === "minStroke"
  const title = {
    minStroke: "Minimum stroke width",
    maxStroke: "Maximum stroke width",
    minMargin: "Minimum trim margin",
    maxTravel: "Maximum pen-up travel",
  }[id]
  return standard({
    id,
    title,
    scope: "scene",
    thresholds: isMin ? { min: value } : { max: value },
    run({ scene }) {
      let measured: number | null | "incomplete"
      if (id === "maxStroke") {
        measured = null
        for (const { strokeWidth: width } of scene.ink()) {
          if (width === null) {
            measured = "incomplete"
            break
          }
          if (width !== undefined) measured = Math.max(measured ?? 0, width)
        }
      } else {
        const { print, plotter } = scene.inventory()
        measured = id === "minStroke" ? print.minStroke : id === "minMargin" ? print.minMargin : plotter.penUp
      }
      if (measured === "incomplete") return report("needs-dom", sheet(scene), "Unknown measurement.")
      const pass = measured === null || (isMin ? measured >= value : measured <= value)
      return report(pass ? "pass" : "fail", sheet(scene), title + ".", measured)
    },
  })
}
export function minStroke(mm: number): SceneCheck {
  return bound("minStroke", mm)
}
export function maxStroke(mm: number): SceneCheck {
  return bound("maxStroke", mm)
}
export function minMargin(mm: number): SceneCheck {
  return bound("minMargin", mm)
}
export function maxTravel(mm: number): SceneCheck {
  return bound("maxTravel", mm)
}

export function noOverlap(a: string, b = a): SceneCheck {
  matches(a)
  matches(b)
  return standard({
    id: "noOverlap",
    title: "Avoid overlap",
    scope: "scene",
    thresholds: { a, b },
    run({ scene }) {
      if (!scene.select(a).length || !scene.select(b).length)
        return report("fail", [], "Missing target.", null, "pairs")
      const pairs = scene.overlaps(a, b)
      const hits = pairs.filter((item) => item.overlaps === true)
      const unknown = pairs.filter((item) => item.overlaps === "needs-dom")
      const keys = [...new Set((hits.length ? hits : unknown).flatMap((item) => [item.a, item.b]))]
      if (!hits.length && unknown.length) return report("needs-dom", keys, "Unknown intersections.", null, "pairs")
      return report(hits.length ? "fail" : "pass", keys, "Overlapping pairs.", hits.length, "pairs")
    },
  })
}

export function noOcclusion(a: string, b = a): SceneCheck {
  matches(a)
  matches(b)
  return standard({
    id: "noOcclusion",
    title: "Keep marks visible",
    scope: "scene",
    thresholds: { a, b },
    run({ scene }) {
      if (!scene.select(a).length || !scene.select(b).length)
        return report("fail", [], "Missing target.", null, "pairs")
      const pairs = scene.occluded(a, b)
      const hits = pairs.filter((pair) => pair.occluded === true)
      const unknown = pairs.filter((pair) => pair.occluded === "needs-dom")
      const keys = [...new Set((hits.length ? hits : unknown).flatMap((pair) => [pair.a, pair.b]))]
      if (!hits.length && unknown.length) return report("needs-dom", keys, "Unknown paint coverage.", null, "pairs")
      return report(hits.length ? "fail" : "pass", keys, "Fully covered pairs.", hits.length, "pairs")
    },
  })
}

export function hierarchy(primary: string, secondary: string, ratio: number): SceneCheck {
  matches(primary)
  matches(secondary)
  limit(ratio, 1)
  return standard({
    id: "hierarchy",
    title: "Compare stroke weights",
    scope: "scene",
    thresholds: { primary, secondary, ratio },
    run({ scene }) {
      const ink = new Map(scene.ink().map((item) => [item.stableKey, item.strokeWidth]))
      const strokes = (selector: string) =>
        scene.subtree(selector).filter((node) => ink.get(node.stableKey) !== undefined)
      const heavy = strokes(primary),
        light = strokes(secondary)
      const keys = [...heavy, ...light].map((node) => node.stableKey)
      if (!heavy.length || !light.length) return report("fail", keys, "Missing stroke.", null, "ratio")
      if (keys.some((key) => ink.get(key) === null))
        return report("needs-dom", keys, "Unknown stroke width.", null, "ratio")
      const min = heavy.reduce((m, node) => Math.min(m, ink.get(node.stableKey) ?? 0), Infinity)
      const max = light.reduce((m, node) => Math.max(m, ink.get(node.stableKey) ?? 0), 0)
      return report(
        min / max >= ratio ? "pass" : "fail",
        keys,
        "Primary to secondary stroke ratio.",
        min / max,
        "ratio",
      )
    },
  })
}

function luminance(color: string): number | undefined {
  const lower = color.toLowerCase()
  const hex = Object.hasOwn(colors, lower) ? colors[lower]! : color
  if (!/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(hex)) return
  const rgb = hex.length === 4 ? hex.slice(1).replace(/./g, "$&$&") : hex.slice(1)
  function channel(i: number) {
    const s = parseInt(rgb.slice(i, i + 2), 16) / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4)
}
export function minContrast(ratio: number, background: string): SceneCheck {
  const paper = luminance(background)
  if (paper === undefined || limit(ratio, 1) > 21)
    throw new RangeError("Expected an opaque RGB background and a contrast ratio from 1 to 21.")
  return standard({
    id: "minContrast",
    title: "Check swatch contrast",
    scope: "scene",
    thresholds: { ratio, background },
    run({ scene }) {
      const { swatches } = scene.inventory().print
      let min = Infinity
      if (swatches !== "incomplete")
        for (const color of swatches) {
          const value = luminance(color)
          if (value === undefined) return report("needs-dom", sheet(scene), "Unknown swatch luminance.", null, "ratio")
          min = Math.min(min, (Math.max(value, paper) + 0.05) / (Math.min(value, paper) + 0.05))
        }
      if (swatches === "incomplete") return report("needs-dom", sheet(scene), "Unknown swatches.", null, "ratio")
      return report(
        min >= ratio ? "pass" : "fail",
        sheet(scene),
        "Minimum swatch contrast.",
        swatches.length ? min : null,
        "ratio",
      )
    },
  })
}

const containment = withinCanvas()
export const builtin = Object.freeze({
  print: policy([containment]),
  plotter: policy([containment, noFill()]),
  laser: policy([containment, duplicateSegments()]),
})
