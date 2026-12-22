import { convertUnit, type Canvas } from "@roktas/sumi/canvas"
import { decimal, element, renderSVG, revise, type PreRender } from "@roktas/sumi/core"
import { label } from "./tag.js"

type Box = Readonly<{ x: number; y: number; w: number; h: number }>
type Affine = readonly [number, number, number, number, number, number]
type Placement = Readonly<Record<"localToMm" | "mmToLocal" | "mmToPDF" | "pdfToMm", Affine>>

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

function centered(x: number, y: number, w: number, h = w): Box {
  return { x: x - w / 2, y: y - h / 2, w, h }
}

export function exportProof(
  review: PreRender,
  canvas: Canvas & Placement,
  ink: readonly ((Box & { stableKey?: string }) | null)[],
  tag: string,
) {
  const { root, original, precision } = review
  const { trim, bleed, unit, localToMm, mmToLocal, mmToPDF, pdfToMm } = canvas
  const text = label(canvas, tag)
  const mm = (value: number) => convertUnit(value / canvas.scale, unit, "mm")
  const local = (value: number) => canvas.toUnit(value, "mm")
  const paper = { x: 0, y: 0, w: mm(trim.width), h: mm(trim.height) }
  const outer = { x: mm(bleed.x - trim.x), y: mm(bleed.y - trim.y), w: mm(bleed.width), h: mm(bleed.height) }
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
  for (const sheet of [paper, outer]) {
    const { x, y, w, h } = sheet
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
    const reserved = [
      { x, y, w: 6, h: 6 },
      { x: x + w - 6, y, w: 6, h: 6 },
      { x, y: y + h - 6, w, h: 6 },
    ]
    const hit = ink.find((box) => box && reserved.some((area) => overlaps(box, area)))
    if (hit) {
      const region = ["top left", "top right", "bottom strip"][reserved.findIndex((area) => overlaps(hit, area))]
      conflict = ` ${hit.stableKey ?? "Ink"} overlaps the ${region} of the ${sheet === outer ? "bleed" : "trim"}.`
      continue
    }
    if (ink.includes(null)) return null

    function coordinate(value: number, printed = Number(decimal(value, precision))) {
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
    coordinate(canvas.toUnit(0.8, "pt"))
    const group = element("g", {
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
    const marked = revise(original, { children: [...original.children, group] })
    const document = [...review.prolog, marked]
    const result = renderSVG(document, { precision })
    const marks = result.root.children.at(-1)
    if (
      marks?.kind !== "element" ||
      [marks, ...marks.children].some(
        (node) =>
          node.kind === "element" &&
          Object.keys(node.css).some(
            (key) => /^(?:stroke|fill|display|opacity)/.test(key) && node.css[key] !== node.attrs[key],
          ),
      )
    )
      throw new TypeError("Drawing styles override the Proof marks.")
    return { document, svg: result.svg, markers, localToMm, mmToLocal, mmToPDF, pdfToMm }
  }
  throw new RangeError("Insufficient clear space for Proof marks." + conflict)
}
