import { convertUnit, type Canvas } from "../canvas/index.js"
import { compose, fit, inverse, rotate, translate, type Affine, type Rect } from "../geometry/index.js"
import type { Occurrence } from "../core/index.js"
import { project, type Box } from "./bounds.js"
import { appearance, type Appearance } from "./paint.js"

function operation(name: string, [a = 0, b, c = 0, d = 0, e = 0, f = 0]: readonly number[]): Affine {
  switch (name) {
    case "translate":
      return translate(a, b ?? 0)
    case "scale":
      return [a, 0, 0, b ?? a, 0, 0]
    case "rotate":
      return rotate(a, b, c)
    case "skewX":
      return [1, 0, Math.tan((a * Math.PI) / 180), 1, 0, 0]
    case "skewY":
      return [1, Math.tan((a * Math.PI) / 180), 0, 1, 0, 0]
    case "matrix":
      return [a, b ?? 0, c, d, e, f]
    default:
      throw new TypeError("Invalid SVG transform.")
  }
}

function transform(parent: Affine, node: Occurrence): Affine {
  let result = parent
  for (const { name, values } of node.transforms ?? []) result = compose(result, operation(name, values))
  return result
}

export type Viewport = { map: Affine; width: number; height: number; window?: Rect | true }

export function descend(node: Occurrence, parent: Viewport, isFrame: boolean, use?: Occurrence): Viewport {
  if (!isFrame && !node.transforms && !parent.window) return parent
  const map = transform(parent.map, node)
  return isFrame ? nested(node, parent, map, use) : { width: parent.width, height: parent.height, map }
}

function rectangle(map: Affine, rect: Rect): Rect | true {
  if ((map[0] || map[3]) && (map[1] || map[2])) return true
  const { x, y, w, h } = project(map, rect)
  return { x, y, width: w, height: h }
}

export function intersect(parent: Rect | boolean, box: Rect | true): Rect | true {
  if (!parent) return box
  if (parent === true || box === true) return true
  const x = Math.max(parent.x, box.x),
    y = Math.max(parent.y, box.y)
  const right = Math.min(parent.x + parent.width, box.x + box.width)
  const bottom = Math.min(parent.y + parent.height, box.y + box.height)
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) }
}

function space(units: string, view: Viewport, box: Box | null): Viewport | undefined {
  if (units === "userSpaceOnUse") return view
  const [a, b, c, d] = view.map
  if (units !== "objectBoundingBox" || !box || !box.w || !box.h || b || c) return
  return {
    width: 1,
    height: 1,
    map: [
      a < 0 ? -box.w : box.w,
      0,
      0,
      d < 0 ? -box.h : box.h,
      a < 0 ? box.x + box.w : box.x,
      d < 0 ? box.y + box.h : box.y,
    ],
  }
}

function region(node: Occurrence, view: Viewport, map: Affine): Rect | true {
  const attrs = node.original.attrs
  const mask = node.tag === "mask"
  const offset = mask ? "-10%" : 0,
    size = mask ? "120%" : 0
  return rectangle(map, {
    x: local(attrs.x ?? offset, view.width),
    y: local(attrs.y ?? offset, view.height),
    width: local(attrs.width ?? size, view.width),
    height: local(attrs.height ?? size, view.height),
  })
}

const empty = { x: 0, y: 0, width: 0, height: 0 }

// Keep the exact visible rectangle. Holes and disconnected regions need a more general representation.
function paintRect(base: Rect, layer: Rect, white: boolean): Rect | true {
  if (!layer.width || !layer.height) return base
  if (!base.width || !base.height) return white ? layer : empty
  const common = intersect(base, layer)
  if (common === true) return true
  const right = base.x + base.width,
    bottom = base.y + base.height
  const end = layer.x + layer.width,
    foot = layer.y + layer.height
  if (white) {
    if (common.width === base.width && common.height === base.height) return layer
    if (common.width === layer.width && common.height === layer.height) return base
    const x = Math.min(base.x, layer.x),
      y = Math.min(base.y, layer.y)
    if (base.y === layer.y && bottom === foot && right >= layer.x && end >= base.x)
      return { ...base, x, width: Math.max(right, end) - x }
    if (base.x === layer.x && right === end && bottom >= layer.y && foot >= base.y)
      return { ...base, y, height: Math.max(bottom, foot) - y }
  } else {
    if (!common.width || !common.height) return base
    if (common.height === base.height) {
      if (layer.x <= base.x) return { ...base, x: end, width: Math.max(0, right - end) }
      if (end >= right) return { ...base, width: layer.x - base.x }
    }
    if (common.width === base.width) {
      if (layer.y <= base.y) return { ...base, y: foot, height: Math.max(0, bottom - foot) }
      if (foot >= bottom) return { ...base, height: layer.y - base.y }
    }
  }
  return true
}

export function clipBox(clip: Occurrence, view: Viewport, box: Box | null, inherited: Appearance): Rect | true {
  const mask = clip.tag === "mask"
  const units = mask ? clip.attrs.maskContentUnits : clip.attrs.clipPathUnits
  const content = space(units ?? "userSpaceOnUse", view, box)
  if (!content || (mask && clip.transforms?.length)) return true
  const bounds = mask ? space(clip.attrs.maskUnits ?? "objectBoundingBox", view, box) : undefined
  if (mask && !bounds) return true
  const limit = bounds && region(clip, bounds, bounds.map)
  const parent = appearance(clip, inherited)
  if (clip.attrs.mask || clip.attrs["clip-path"] || parent.mask || parent["clip-path"] || parent.display === "none")
    return true
  if (mask && Number(parent.opacity ?? 1) !== 1) return true
  let visible: Rect = empty
  for (const child of clip.children) {
    if (child.kind === "comment") continue
    if (child.kind !== "element" || child.tag !== "rect" || child.attrs.rx || child.attrs.ry) return true
    const paint = appearance(child, parent)
    if (
      child.attrs.mask ||
      child.attrs["clip-path"] ||
      paint.mask ||
      paint["clip-path"] ||
      paint.display === "none" ||
      paint.visibility === "hidden"
    )
      return true
    // Chromium and librsvg disagree on these bounding-box masks.
    if (
      mask &&
      units === "objectBoundingBox" &&
      (clip.attrs.maskUnits === "userSpaceOnUse" ||
        ["x", "y", "width", "height"].some((key) => child.attrs[key]?.endsWith("%")))
    )
      return true
    const area = region(child, view, transform(transform(content.map, clip), child))
    const layer = limit ? intersect(limit, area) : area
    if (layer === true) return true
    let white = true
    if (mask) {
      if (paint.stroke && paint.stroke !== "none") return true
      const fill = (paint.fill ?? "black").toLowerCase()
      if (fill === "none" || fill === "transparent" || paint.opacity === "0" || paint["fill-opacity"] === "0") continue
      if (Number(paint.opacity ?? 1) !== 1 || Number(paint["fill-opacity"] ?? 1) !== 1) return true
      white = ["white", "#fff", "#ffffff"].includes(fill)
      if (!white && !["black", "#000", "#000000"].includes(fill)) return true
    }
    const result = paintRect(visible, layer, white)
    if (result === true) return true
    visible = result
  }
  return visible
}

export type SceneCanvas = Canvas &
  Readonly<{
    localToMm: Affine
    mmToLocal: Affine
    mmToPDF: Affine
    pdfToMm: Affine
  }>

export function coordinates(canvas: Canvas, localToMm: Affine): SceneCanvas {
  const { trim, bleed, unit, scale } = canvas
  const points = convertUnit(1, "mm", "pt")
  const left = convertUnit((trim.x - bleed.x) / scale, unit, "pt")
  const bottom = convertUnit((bleed.y - trim.y + bleed.height) / scale, unit, "pt")
  const mmToPDF: Affine = [points, 0, 0, -points, left, bottom]
  return Object.freeze({
    ...canvas,
    localToMm: Object.freeze(localToMm),
    mmToLocal: Object.freeze(inverse(localToMm)),
    mmToPDF: Object.freeze(mmToPDF),
    pdfToMm: Object.freeze(inverse(mmToPDF)),
  })
}

export function trimSize({ trim, unit, scale = 1 }: Pick<Canvas, "trim" | "unit"> & { scale?: number }) {
  return { width: convertUnit(trim.width / scale, unit, "mm"), height: convertUnit(trim.height / scale, unit, "mm") }
}

export function viewport(root: Occurrence, canvas: Canvas): Viewport {
  const mm = convertUnit(1, canvas.unit, "mm") / canvas.scale
  const { width, height } = canvas.bleed
  if (root.meta.origin === "authored") {
    const box = root.original.attrs.viewBox
    if (
      Array.isArray(box) &&
      box[0] === canvas.bleed.x &&
      box[1] === canvas.bleed.y &&
      box[2] === width &&
      box[3] === height
    )
      return { width, height, map: [mm, 0, 0, mm, -canvas.trim.x * mm, -canvas.trim.y * mm] }
    const view = frame(root, width * mm, height * mm, mm)
    return {
      ...view,
      map: compose(translate((canvas.bleed.x - canvas.trim.x) * mm, (canvas.bleed.y - canvas.trim.y) * mm), view.map),
    }
  }
  return frame(root, width * mm, height * mm, convertUnit(1, "px", "mm"))
}

export function local(value: unknown, span: number): number {
  if (typeof value === "number") return value
  const text = String(value)
  if (text.endsWith("%")) return (parseFloat(text) * span) / 100
  const unit = text.slice(-2)
  if (unit === "px" || unit === "in" || unit === "mm" || unit === "cm" || unit === "pt")
    return convertUnit(parseFloat(text), unit, "px")
  return Number(text)
}

function nested(node: Occurrence, parent: Viewport, base: Affine, use?: Occurrence): Viewport {
  const { attrs } = node.original
  const x = local(attrs.x ?? 0, parent.width)
  const y = local(attrs.y ?? 0, parent.height)
  const width = local(use?.original.attrs.width ?? attrs.width ?? "100%", parent.width)
  const height = local(use?.original.attrs.height ?? attrs.height ?? "100%", parent.height)
  const view = frame(node, width, height, 1)
  return {
    ...view,
    map: compose(compose(base, translate(x, y)), view.map),
    window: rectangle(base, { x, y, width, height }),
  }
}

function frame(node: Occurrence, width: number, height: number, unit: number): Viewport {
  if (width <= 0 || height <= 0) throw new RangeError("Expected positive viewport dimensions.")
  if (!node.viewBox) return { map: [unit, 0, 0, unit, 0, 0], width: width / unit, height: height / unit }
  const [x = 0, y = 0, w = 0, h = 0] = node.viewBox
  if (w <= 0 || h <= 0) throw new RangeError("Expected positive viewport dimensions.")
  const sx = width / w,
    sy = height / h
  const aspect = node.attrs.preserveAspectRatio?.trim().replace(/\s+/g, " ") ?? "xMidYMid meet"
  if (aspect === "xMidYMid meet" || aspect === "xMidYMid")
    return { width: w, height: h, map: fit({ x, y, width: w, height: h }, { x: 0, y: 0, width, height }) }
  if (aspect === "none") return { width: w, height: h, map: [sx, 0, 0, sy, -x * sx, -y * sy] }
  const match = /^x(Min|Mid|Max)Y(Min|Mid|Max)(?:\s+(meet|slice))?$/.exec(aspect)
  if (!match) throw new TypeError("Invalid preserveAspectRatio.")
  const scale = match[3] === "slice" ? Math.max(sx, sy) : Math.min(sx, sy)
  const dx = (width - w * scale) * (match[1] === "Max" ? 1 : match[1] === "Mid" ? 0.5 : 0)
  const dy = (height - h * scale) * (match[2] === "Max" ? 1 : match[2] === "Mid" ? 0.5 : 0)
  return {
    // Percentages use the viewBox, including when alignment leaves space around it.
    width: w,
    height: h,
    map: [scale, 0, 0, scale, dx - x * scale, dy - y * scale],
  }
}
