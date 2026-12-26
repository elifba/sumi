import { round } from "@elifba/sumi/math"
import { nestSVG } from "#format"
import { coordinates, sheets } from "#coordinates"
import type { SceneCanvas } from "@elifba/sumi/scene"
import { convertUnit, type Paper } from "@elifba/sumi/canvas"
import { element, renderSVG, revise, type Document, type PreRender } from "@elifba/sumi/core"
import { label } from "./tag.js"

type Rect = Readonly<{ x: number; y: number; width: number; height: number }>
export type Proof = Pick<SceneCanvas, "localToMm" | "mmToLocal" | "mmToPDF" | "pdfToMm"> & {
  document: Document
  svg: string
  markers: { x: number; y: number }[]
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

function centered(x: number, y: number, width: number, height = width): Rect {
  return { x: x - width / 2, y: y - height / 2, width, height }
}

function frame({ original, ids }: PreRender, source: SceneCanvas, stock: Paper) {
  const { trim, bleed, unit, scale } = source
  const dx = (convertUnit(stock.width, stock.unit, unit) - source.paper.width) / 2
  const dy = (convertUnit(stock.height, stock.unit, unit) - source.paper.height) / 2
  const left = trim.x - bleed.x
  const top = trim.y - bleed.y
  const clear = Math.min(
    dx * scale - Math.max(left, bleed.width - trim.width - left),
    dy * scale - Math.max(top, bleed.height - trim.height - top),
  )
  if (clear < source.toUnit(6, "mm"))
    throw new RangeError("Insufficient clear space for Proof marks around the original sheet.")
  const canvas = coordinates(source.with({ bleed: [dy, dx] }), source.localToMm)
  const { x, y, width, height } = canvas.bleed
  // Clip explicitly because the Drawing can set overflow to visible even on nested SVGs.
  let id = "ProofBounds"
  while (ids.has(id)) id += "X"
  const clip = element("clipPath", { id, children: element("rect", bleed) })
  const { metadata, namespaces, sheet } = nestSVG(original, bleed)
  const outer = revise(original, {
    attrs: {
      ...namespaces,
      width: stock.width + stock.unit,
      height: stock.height + stock.unit,
      viewBox: [x, y, width, height],
    },
    children: [
      ...metadata,
      element("defs", { children: clip }),
      element("g", { "clip-path": "url(#" + id + ")", children: sheet }),
    ],
  })
  return { original: outer, canvas }
}

export function exportProof(
  review: PreRender,
  source: SceneCanvas,
  ink: readonly ((Rect & { stableKey?: string }) | null)[],
  tag: string,
  stock?: Paper,
): Proof | null {
  const { root, precision } = review
  const { original, canvas } = stock ? frame(review, source, stock) : { original: review.original, canvas: source }
  const { trim, bleed, unit, localToMm, mmToLocal, mmToPDF, pdfToMm } = canvas
  const text = label(canvas, tag)
  const mm = (value: number) => convertUnit(value / canvas.scale, unit, "mm")
  const local = (value: number) => canvas.toUnit(value, "mm")
  const paper = { x: 0, y: 0, width: mm(trim.width), height: mm(trim.height) }
  const outer = { x: mm(bleed.x - trim.x), y: mm(bleed.y - trim.y), width: mm(bleed.width), height: mm(bleed.height) }
  const paint = { ...root.attrs, ...root.css }
  if (
    root.meta.origin !== "authored" ||
    root.transforms ||
    paint.display === "none" ||
    Number(paint.opacity ?? 1) !== 1 ||
    paint.mask ||
    paint["clip-path"]
  )
    throw new TypeError("Proof marks require an opaque, untransformed SVG root without clipping.")
  let conflict = ""
  for (const sheet of stock ? [outer] : [paper, outer]) {
    const { x, y, width: w, height: h } = sheet
    if (w < text.width + 12 || h <= 12) continue
    const markers = [
      { x: x + 4, y: y + 4 },
      { x: x + w - 4, y: y + 4 },
      { x: x + w - 4, y: y + h - 4 },
      { x: x + 4, y: y + h - 4 },
    ]
    const cx = x + w / 2,
      cy = y + h - 3
    if (
      sheet === outer &&
      (markers.some((p) => overlaps(paper, centered(p.x, p.y, 3))) ||
        overlaps(paper, centered(cx, cy, text.width, text.height)))
    )
      continue
    const reserved: Rect[] = [
      { x, y, width: 6, height: 6 },
      { x: x + w - 6, y, width: 6, height: 6 },
      { x, y: y + h - 6, width: w, height: 6 },
    ]
    const hit = !stock && ink.find((box) => box && reserved.some((area) => overlaps(box, area)))
    if (hit) {
      const region = ["top left", "top right", "bottom strip"][reserved.findIndex((area) => overlaps(hit, area))]
      conflict = ` ${hit.stableKey ?? "Ink"} overlaps the ${region} of the ${sheet === outer ? "bleed" : "trim"}.`
      continue
    }
    if (!stock && ink.includes(null)) return null

    function coordinate(value: number, printed = round(value, precision)) {
      if (Math.abs(mm(printed - value)) > 0.01) throw new RangeError("Increase precision to place the Proof marks.")
      return printed
    }
    function square(centerX: number, centerY: number, size: number, fill: string) {
      const side = coordinate(local(size))
      const left = trim.x + local(centerX - size / 2)
      const top = trim.y + local(centerY - size / 2)
      coordinate(left + local(size), coordinate(left) + side)
      coordinate(top + local(size), coordinate(top) + side)
      return element("rect", {
        x: left,
        y: top,
        width: side,
        height: side,
        fill,
        stroke: "none",
      })
    }
    if (stock) {
      for (const box of [source.bleed, bleed]) {
        coordinate(box.x + box.width, coordinate(box.x) + coordinate(box.width))
        coordinate(box.y + box.height, coordinate(box.y) + coordinate(box.height))
      }
    }
    coordinate(canvas.toUnit(0.8, "pt"))
    // Marks use sheet units. A custom viewBox can scale the axes independently.
    const sx = mmToLocal[0] / local(1),
      sy = mmToLocal[3] / local(1)
    const dx = mmToLocal[4] - trim.x * sx,
      dy = mmToLocal[5] - trim.y * sy
    const transformed =
      !stock && (Math.abs(sx - 1) > 1e-12 || Math.abs(sy - 1) > 1e-12 || Math.abs(dx) > 1e-12 || Math.abs(dy) > 1e-12)
    if (transformed) {
      for (const [scale, offset, start, span] of [
        [sx, dx, trim.x + local(x), local(w)],
        [sy, dy, trim.y + local(y), local(h)],
      ] as const) {
        for (const edge of [start, start + span]) {
          const error = (round(scale, precision) - scale) * edge + round(offset, precision) - offset
          if (Math.abs(mm(error / scale)) > 0.01) throw new RangeError("Increase precision to place the Proof marks.")
        }
      }
    }
    const group = element("g", {
      ...(transformed && { transform: `matrix(${sx} 0 0 ${sy} ${dx} ${dy})` }),
      visibility: "visible",
      "fill-opacity": 1,
      "stroke-opacity": 1,
      children: [
        element("title", { children: tag }),
        ...markers.map((p) => square(p.x, p.y, 3, "black")),
        square(x + 4, y + 4, 1, "white"),
        text.draw(trim.x + local(cx), trim.y + local(cy)),
      ],
    })
    const marked = revise(original, {
      children: [...original.children, group],
      ...(review.extensions && { extensions: review.extensions }),
    })
    sheets.set(marked, canvas)
    const document = [...review.prolog, marked]
    const result = renderSVG(document, { precision })
    if (stock) {
      const clipped = result.root.children.at(-2)
      if (clipped?.kind !== "element" || !clipped.attrs["clip-path"] || clipped.css["clip-path"] || clipped.transforms)
        throw new TypeError("Drawing styles override the Proof clip.")
    }
    const marks = result.root.children.at(-1)
    if (
      marks?.kind !== "element" ||
      [marks, ...marks.children].some(
        (node) =>
          node.kind === "element" &&
          Object.keys(node.css).some(
            (key) =>
              /^(?:stroke|fill|display|opacity)/.test(key) &&
              node.css[key] !== node.attrs[key] &&
              !(node.attrs.stroke === "none" && key.startsWith("stroke-")),
          ),
      )
    )
      throw new TypeError("Drawing styles override the Proof marks.")
    return { document, svg: result.svg, markers, localToMm, mmToLocal, mmToPDF, pdfToMm }
  }
  throw new RangeError("Insufficient clear space for Proof marks." + conflict)
}
