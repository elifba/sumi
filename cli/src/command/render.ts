import { canvasOf, convertUnit, Scene, renderSVG, type PreRender } from "@elifba/sumi"
import { decimal, revise } from "@elifba/sumi/core"
import { hash } from "@elifba/sumi/scene"
import { nestSVG } from "#format"
import { Failure, detail } from "../error.js"
import { install } from "../output.js"
import type { Options } from "../parse.js"
import { prepare, type Prepared, type Selected } from "../prepare.js"

async function registration(clean: Prepared, { profile: override, paper }: Options) {
  const { provenance } = clean
  const review = override === undefined ? clean : await clean.revise({ profile: override })
  if (review.provenance.geometryHash !== provenance.geometryHash)
    throw new Failure("validation-error", "The review Profile changes the Drawing geometry.")
  const { profile } = review.selection
  const printedStyleHash = review.provenance.styleHash
  const { sumiVersion, geometryHash, styleHash } = provenance
  const source =
    "matrix" in provenance
      ? { matrix: provenance.matrix, variantId: provenance.variantId }
      : { drawing: provenance.drawing }
  const digest = await hash([source, sumiVersion, geometryHash, styleHash, profile, printedStyleHash])
  const tag = "M1 " + digest.slice(0, 16)
  const { exportProof } = await import("@elifba/sumi/export")
  try {
    const scene = Scene(review.tree)
    const visible = paper ? [] : scene.select(scene.ink().map((mark) => mark.stableKey))
    const unknown = visible.find((node) => node.boundsKind.ink === "unknown")
    const ink = visible.flatMap((node) =>
      node.boundsKind.ink === "unknown"
        ? [null]
        : node.inkBounds
          ? [{ ...node.inkBounds, stableKey: node.stableKey }]
          : [],
    )
    const result = exportProof(review.tree, scene.canvas, ink, tag, paper)
    if (!result) return { unknown: unknown?.stableKey }
    const { document, svg, ...placement } = result
    return { document, svg, proof: { profile, printedStyleHash, tag, ...placement } }
  } catch (error) {
    throw new Failure("validation-error", detail(error))
  }
}

async function crop(
  { original, prolog, precision, root }: PreRender,
  { x, y, width, height, zoom }: NonNullable<Options["crop"]>,
) {
  const canvas = canvasOf(original)
  const { trim, bleed } = canvas
  const imported = root.meta.origin === "derendered"
  const drawingLength = (mm: number) => (imported ? convertUnit(mm, "mm", "px") : canvas.toUnit(mm, "mm"))
  const viewBox = [trim.x + drawingLength(x), trim.y + drawingLength(y), drawingLength(width), drawingLength(height)]
  const paper = (mm: number) => decimal(mm * zoom, precision) + "mm"
  if ([width, height].some((mm) => paper(mm) === "0mm" || decimal(drawingLength(mm), precision) === "0"))
    throw new RangeError("Increase precision to represent the crop.")
  const viewport = imported
    ? { x: "0", y: "0", width: original.attrs.width ?? "300", height: original.attrs.height ?? "150" }
    : bleed
  const { metadata, namespaces, sheet } = nestSVG(original, viewport)
  const frame = revise(original, {
    attrs: {
      ...namespaces,
      width: paper(width),
      height: paper(height),
      viewBox: viewBox.map((n) => decimal(n, precision)).join(" "),
    },
    children: [...metadata, sheet],
  })
  const document = imported ? (await import("@elifba/sumi/derender")).sanitize([...prolog, frame]) : [...prolog, frame]
  return { document, svg: renderSVG(document, { precision }).svg }
}

export async function render(
  options: Options,
  sumiVersion: string,
  selected?: Selected,
): Promise<{ svg: string; payload: object; failure?: Failure }> {
  const clean = await prepare(options.proof ? { ...options, profile: undefined } : options, sumiVersion, selected)
  const { provenance, files } = clean
  const result = options.proof ? await registration(clean, options) : undefined
  if (result && "unknown" in result)
    return {
      svg: "",
      payload: { complete: false, provenance },
      failure: new Failure(
        "incomplete-proof",
        "Cannot measure the clearance for Proof marks at " + result.unknown + ".",
        3,
        result.unknown ? { target: result.unknown } : {},
      ),
    }
  let frame
  try {
    if (options.crop) frame = await crop(clean.tree, options.crop)
  } catch (error) {
    throw new Failure("validation-error", detail(error))
  }
  const svg = frame?.svg ?? result?.svg ?? clean.tree.svg
  const { output, overwrite } = options
  selected?.signal.throwIfAborted()
  let content: string | Uint8Array = svg
  if (options.format === "png") {
    const { exportPNG, BackendError } = await import("@elifba/sumi/export")
    const { prolog, original, precision } = clean.tree
    try {
      content = await exportPNG(frame?.document ?? result?.document ?? [...prolog, original], { precision })
    } catch (error) {
      if (error instanceof BackendError) throw new Failure("backend-unavailable", detail(error), 6)
      if (error instanceof RangeError || error instanceof TypeError)
        throw new Failure("validation-error", detail(error))
      throw new Failure("output-error", detail(error), 6)
    }
    selected?.signal.throwIfAborted()
  }
  if (output) install(output, content, overwrite, files)
  return {
    svg,
    payload: {
      complete: true,
      provenance,
      ...(result && { proof: result.proof }),
      ...(options.crop && { crop: options.crop }),
      ...(output ? { output, bytes: Buffer.byteLength(content) } : { svg }),
    },
  }
}
