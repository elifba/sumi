import { convertUnit } from "moyo/canvas";
import { renderSVG, type Document, type RenderOptions } from "moyo/core";

export class BackendUnavailable extends Error {
  readonly code = "backend-unavailable";
}

type Rasterize = (svg: string, width: number, height: number) => Promise<Uint8Array>;
export function encoder(rasterize: Rasterize) {
  return async (
    input: Document,
    { dpi = 96, ...options }: RenderOptions & { dpi?: number } = {},
  ): Promise<Uint8Array> => {
    if (!Number.isFinite(dpi) || dpi <= 0) throw new RangeError("Expected positive DPI.");
    const { svg, root } = renderSVG(input, options);
    function pixels(length: string | undefined) {
      const match = length?.match(/^([0-9.]+)(mm|cm|in|pt|px)?$/);
      if (!match) throw new RangeError("PNG output needs explicit sheet dimensions.");
      const unit = match[2];
      const pixelsAt96 = convertUnit(
        Number(match[1]),
        unit === "mm" || unit === "cm" || unit === "in" || unit === "pt" ? unit : "px",
        "px",
      );
      const count = pixelsAt96 * (dpi / 96);
      // Unit conversion can put an exact pixel boundary a few ulps above the integer.
      return Math.ceil(count - 4 * Number.EPSILON * count);
    }
    const width = pixels(root.attrs.width),
      height = pixels(root.attrs.height);
    if (!(width > 0 && height > 0) || width * height > 64 * 1024 * 1024)
      throw new RangeError("PNG dimensions exceed the supported range.");
    const bytes = await rasterize(svg, width, height);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (
      bytes.length < 45 ||
      view.getBigUint64(0) !== 0x89504e470d0a1a0an ||
      view.getUint32(12) !== 0x49484452 ||
      view.getUint32(16) !== width ||
      view.getUint32(20) !== height ||
      view.getUint32(bytes.length - 8) !== 0x49454e44
    )
      throw new Error("The encoder returned an invalid PNG or unexpected dimensions.");
    return bytes;
  };
}
