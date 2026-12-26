import { existsSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { Scene, type PreRender, type Provenance, type Variant } from "@elifba/sumi"
import { diff, MissingBaselineError, type Side, type SemanticDiff } from "@elifba/sumi/audit"
import { decodeScene } from "@elifba/sumi/wire"
import { decodeBaseline } from "../baseline.js"
import { Failure, detail } from "../error.js"
import type { Sources } from "../loader/resolve.js"
import { install, response } from "../output.js"
import type { Options } from "../parse.js"
import { readJSON, variant } from "../variant.js"
import { prepare, type Selected } from "../prepare.js"

type Current = { provenance: Provenance | null; saved?: Variant }
function side({ tree, provenance, saved }: Current & { tree: PreRender }): Side & Current {
  return { snapshot: Scene(tree).snapshot(provenance ?? {}), provenance, ...(saved && { saved }) }
}

export async function baseline<T>(
  options: Options,
  files: Sources,
  saved: Variant | undefined,
  read: (input: string, files: Sources, root?: string) => Promise<T>,
) {
  const path = options.baseline
  if (path?.startsWith("git:")) {
    const { revision } = await import("../loader/git.js")
    const entry = saved
      ? resolve(dirname(options.input), "matrix" in saved ? saved.matrix : saved.drawing)
      : options.input
    return revision(entry, path.slice(4), (file, root) => read(file, new Map(), root))
  }
  if (!path || !existsSync(path)) throw new Failure("missing-baseline", "Cannot find the reference document.")
  return read(path, files)
}

export function referenceOptions(options: Options, input: string): Options {
  const { variantId: _id, style: _style, ...rest } = options
  return { ...rest, input, profile: undefined, params: {}, output: undefined, precision: undefined }
}

export async function reference(options: Options, version: string, files: Sources, current: Current): Promise<Side> {
  return baseline(options, files, current.saved, async (input, sources, root) => {
    const base = referenceOptions(options, input)
    if (root && !current.provenance) return side(await (await import("../prepare.js")).reopen(base))
    let saved = root ? current.saved : undefined
    if (/\.json$/i.test(input)) {
      const data = readJSON(input, sources)
      try {
        if (data && typeof data === "object" && "schemaVersion" in data) {
          if (data.schemaVersion === "sumi.baseline/1") return decodeBaseline(data)
          if (data.schemaVersion === "sumi.scene/1") return { snapshot: decodeScene(data), provenance: null }
        }
        saved = variant(data)
      } catch (error) {
        if (error instanceof Failure) throw error
        throw new Failure("invalid-input", detail(error))
      }
    }
    const source = /\.svg$/i.test(input)
      ? await (await import("../prepare.js")).reopen(base)
      : await prepare(base, version, undefined, {
          ...(current.provenance && "matrix" in current.provenance && { cellId: current.provenance.variantId }),
          ...(saved && { saved }),
          ...(root && { root }),
        })
    for (const [path, digest] of source.files) sources.set(path, digest)
    return side(source)
  })
}

function compare(a: Side, b: Side, mode: SemanticDiff["mode"], locks: readonly string[]) {
  try {
    const result = diff(a, b, { mode, locks })
    const failure =
      result.verdict === "lock-violation"
        ? new Failure("lock-violation", "A protected target changed.", 5)
        : result.verdict === "incomplete"
          ? new Failure("incomplete-diff", "Some occurrences could not be compared.", 3)
          : undefined
    return { payload: { diff: result }, failure }
  } catch (error) {
    throw new Failure(error instanceof MissingBaselineError ? "missing-baseline" : "invalid-input", detail(error))
  }
}

export async function run(options: Options, version: string) {
  const files: Sources = new Map()
  async function read(input: string) {
    const request = { ...options, input, output: undefined }
    const source = /\.svg$/i.test(input)
      ? await (await import("../prepare.js")).reopen(request)
      : await prepare(request, version)
    for (const [path, digest] of source.files) files.set(path, digest)
    return side(source)
  }
  const b = await read(options.second ?? options.input)
  const a = options.second ? await read(options.input) : await reference(options, version, files, b)
  const left = a.provenance,
    right = b.provenance
  const mode = options.baseline
    ? "baseline"
    : !left || !right
      ? "inkscape"
      : "matrix" in left && "matrix" in right && left.matrix === right.matrix
        ? "variant"
        : "baseline"
  const result = compare(a, b, mode, options.locks)
  if (options.output)
    install(
      options.output,
      JSON.stringify(response("diff", result.payload, result.failure)) + "\n",
      options.overwrite,
      files,
    )
  return result
}

export function sequence(options: Options, version: string) {
  let previous: Promise<Side> | undefined
  async function read(selected: Selected) {
    return side(await prepare(options, version, selected))
  }
  return async (a: Selected, b: Selected) => {
    const first = previous ?? read(a)
    previous = read(b)
    const [left, right] = await Promise.all([first, previous])
    return compare(left, right, "sequence", options.locks)
  }
}
