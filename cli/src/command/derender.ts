import { decompile } from "@elifba/sumi/derender"
import { Failure, detail } from "../error.js"
import type { Sources } from "../loader/resolve.js"
import { install } from "../output.js"
import type { Options } from "../parse.js"
import { readSVG } from "../prepare.js"

export async function derender(options: Options): Promise<object> {
  const { input, output, overwrite } = options
  const files: Sources = new Map()
  const xml = await readSVG(input, files)
  let tsx: string
  try {
    tsx = decompile(xml, options)
  } catch (error) {
    throw new Failure("invalid-input", detail(error))
  }
  if (!output) return { tsx }
  install(output, tsx, overwrite, files)
  return { output, bytes: Buffer.byteLength(tsx) }
}
