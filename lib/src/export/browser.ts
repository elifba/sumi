import { BackendUnavailableError, encoder } from "./png.js"

export { exportProof, type Proof } from "./proof.js"
export { BackendUnavailableError }

export const exportPNG: ReturnType<typeof encoder> = encoder(async (svg, width, height) => {
  if (typeof document === "undefined" || typeof Image === "undefined")
    throw new BackendUnavailableError("No browser canvas is available.")
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext("2d")
  if (!context) throw new BackendUnavailableError("Cannot create a 2D context.")
  // A standalone image needs an explicit namespace, even for an imported fragment.
  const source = svg
    .replace(/^(?:(?:<\?xml .*?\?>|<!--[\s\S]*?-->)\n)*/, "")
    .replace(/^<svg(?!\s+xmlns=)/, '<svg xmlns="http://www.w3.org/2000/svg"')
  const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml" }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    context.drawImage(image, 0, 0, width, height)
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"))
    if (!png) throw new BackendUnavailableError("Cannot encode PNG.")
    return new Uint8Array(await png.arrayBuffer())
  } finally {
    URL.revokeObjectURL(url)
  }
})
