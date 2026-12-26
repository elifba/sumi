import { execFile } from "node:child_process"
import { BackendUnavailableError, encoder } from "./png.js"

export { exportProof, type Proof } from "./proof.js"
export { BackendUnavailableError }

export const exportPNG: ReturnType<typeof encoder> = encoder(
  (svg, width, height) =>
    new Promise((resolve, reject) => {
      const child = execFile(
        "rsvg-convert",
        ["--format=png", "--width=" + width, "--height=" + height],
        { encoding: "buffer", maxBuffer: width * height * 5 + 65536 },
        (error, bytes) => {
          if (error) {
            if (error.code === "ENOENT" || error.code === "EACCES")
              reject(new BackendUnavailableError("Cannot run rsvg-convert."))
            else reject(error)
            return
          }
          resolve(bytes)
        },
      )
      child.stdin?.on("error", (error: NodeJS.ErrnoException) => {
        if (error.code !== "EPIPE") reject(error)
      })
      child.stdin?.end(svg)
    }),
)
