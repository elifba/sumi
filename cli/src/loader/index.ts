import { existsSync } from "node:fs"
import { Failure, detail } from "../error.js"
import { collect, resolveEntry, type Sources } from "./resolve.js"

export { source, type Sources } from "./resolve.js"

export async function load(input: string, files: Sources, root?: string): Promise<unknown> {
  try {
    const entry = resolveEntry(input, files, root)
    const loader = process.versions.bun ? await import("./bun.js") : await import("./node.js")
    const definition = await loader.drawing(entry, files)
    collect(entry, files)
    return definition
  } catch (error) {
    if (error instanceof Failure) throw error
    if (!existsSync(input)) throw new Failure("input-read-error", detail(error), 6)
    throw new Failure("module-load-error", detail(error))
  }
}
