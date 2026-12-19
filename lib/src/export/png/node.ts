import { execFile } from "node:child_process";
import { BackendUnavailable, encoder } from "./index.js";

export { exportProof } from "../proof.js";
export { BackendUnavailable };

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
              reject(new BackendUnavailable("Cannot run rsvg-convert."));
            else reject(error);
            return;
          }
          resolve(bytes);
        },
      );
      child.stdin?.on("error", (error: NodeJS.ErrnoException) => {
        if (error.code !== "EPIPE") reject(error);
      });
      child.stdin?.end(svg);
    }),
);
