import { convertUnit } from "@elifba/sumi/canvas"
import { rendered } from "#format"
import { renderSVG, type Document, type RenderedSVG, type RenderOptions } from "@elifba/sumi/core"

export class BackendUnavailableError extends Error {
  readonly code = "backend-unavailable"
  override readonly name = "BackendUnavailableError"
}

type Resolution =
  | { dpi?: number; width?: never; height?: never }
  | { width: number; height?: never; dpi?: never }
  | { height: number; width?: never; dpi?: never }

function pixels(length: string | undefined) {
  const match = length?.match(/^([0-9.]+)(mm|cm|in|pt|px)?$/)
  if (!match) throw new RangeError("PNG output needs explicit sheet dimensions.")
  const unit = match[2]
  return convertUnit(
    Number(match[1]),
    unit === "mm" || unit === "cm" || unit === "in" || unit === "pt" ? unit : "px",
    "px",
  )
}

type Rasterize = (svg: string, width: number, height: number) => Promise<Uint8Array>
export function encoder(defaultRasterize: Rasterize) {
  return async (
    input: Document | RenderedSVG,
    {
      dpi,
      width: targetWidth,
      height: targetHeight,
      rasterize = defaultRasterize,
      ...options
    }: RenderOptions & Resolution & { rasterize?: Rasterize } = {},
  ): Promise<Uint8Array> => {
    if ([dpi, targetWidth, targetHeight].filter((v) => v !== undefined).length > 1)
      throw new RangeError("Choose DPI, width or height.")
    if (dpi !== undefined && (!Number.isFinite(dpi) || dpi <= 0)) throw new RangeError("Expected positive DPI.")
    for (const size of [targetWidth, targetHeight]) {
      if (size !== undefined && (!Number.isSafeInteger(size) || size <= 0))
        throw new RangeError("Expected a positive pixel count.")
    }
    if ("root" in input && (options.precision !== undefined || options.extensions !== undefined))
      throw new TypeError("Apply render options before exporting a rendered SVG.")
    const image = rendered("root" in input ? input : renderSVG(input, options))
    const { svg } = image
    const w = pixels(image.width)
    const h = pixels(image.height)
    const factor =
      targetWidth !== undefined ? targetWidth / w : targetHeight !== undefined ? targetHeight / h : (dpi ?? 96) / 96
    function scaled(length: number) {
      const count = length * factor
      // Unit conversion can put an exact pixel boundary a few ulps above the integer.
      return Math.ceil(count - 4 * Number.EPSILON * count)
    }
    const width = targetWidth ?? scaled(w)
    const height = targetHeight ?? scaled(h)
    if (!(width > 0 && height > 0) || width * height > 64 * 1024 * 1024)
      throw new RangeError("PNG dimensions exceed the supported range.")
    const bytes = await rasterize(svg, width, height)
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (
      bytes.length < 45 ||
      view.getBigUint64(0) !== 0x89504e470d0a1a0an ||
      view.getUint32(12) !== 0x49484452 ||
      view.getUint32(16) !== width ||
      view.getUint32(20) !== height ||
      view.getUint32(bytes.length - 8) !== 0x49454e44
    )
      throw new Error("The encoder returned an invalid PNG or unexpected dimensions.")
    return bytes
  }
}
