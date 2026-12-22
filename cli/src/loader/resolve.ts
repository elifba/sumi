import { existsSync, readFileSync, realpathSync, statSync } from "node:fs"
import { dirname, extname, join, sep } from "node:path"
import { createHash } from "node:crypto"
import { Failure, detail } from "../error.js"

export type Sources = Map<string, string>
// The ESM cache skips load hooks when a second entry imports an existing module.
const imports = new Map<string, Set<string>>()
const digests: Sources = new Map()
const roots = new Map<string, string>()

// Only an existing SVGX file takes precedence over a bare package name.
export function specifier(parent: string, name: string): string {
  const ext = extname(parent)
  if ((ext && ext.toLowerCase() !== ".svgx") || !/^(?:\.\.?\/)*(?:[\w-]+\/)*[\w-]+$/.test(name)) return name
  const path = (name.startsWith(".") ? name : "./" + name) + ".svgx"
  return statSync(join(dirname(parent), path), { throwIfNoEntry: false })?.isFile() ? path : name
}

export function inside(path: string, root: string) {
  if (!path.startsWith(root + sep) || !existsSync(path) || !realpathSync(path).startsWith(root + sep))
    throw new Failure("module-load-error", "A historical module is missing or outside the revision.")
}

export function dependency(parent: string, path: string): string {
  const file = resolve(path)
  const root = roots.get(parent)
  if (root) {
    inside(file, root)
    roots.set(file, root)
  }
  const edges = imports.get(parent) ?? new Set<string>()
  edges.add(file)
  imports.set(parent, edges)
  return file
}

export function source(path: string, files: Sources): string {
  try {
    const canonical = realpathSync(path)
    const extension = extname(path).toLowerCase()
    if (/\.(svg|json)$/i.test(canonical) && extension !== extname(canonical).toLowerCase())
      throw new Failure("invalid-input", "Cannot load SVG or JSON data as code.")
    const bytes = readFileSync(canonical)
    files.set(canonical, createHash("sha256").update(bytes).digest("hex"))
    return bytes.toString("utf8")
  } catch (error) {
    if (error instanceof Failure) throw error
    const parent = [...imports].find(([, children]) => children.has(path))?.[0]
    const message = parent ? "Import from " + parent + " failed. " + detail(error) : detail(error)
    throw new Failure("input-read-error", message, 6)
  }
}

function resolve(path: string): string {
  if (!/\.(?:svgx?|tsx?|m?js|json)$/i.test(path))
    throw new Failure("invalid-input", `Unsupported local import ${path}.`)
  if (!path.endsWith(".js") || existsSync(path)) return path
  const stem = path.slice(0, -3)
  const ts = stem + ".ts"
  const tsx = ts + "x"
  if (!existsSync(ts)) return existsSync(tsx) ? tsx : path
  if (existsSync(tsx)) throw new Failure("ambiguous-import", `Both ${ts} and ${tsx} exist.`)
  return ts
}

export async function load(input: string, files: Sources, root?: string): Promise<unknown> {
  const extension = extname(input).toLowerCase()
  if (input === "-" || (extension && ![".svgx", ".ts", ".tsx", ".js", ".mjs"].includes(extension)))
    throw new Failure("invalid-input", "Expected a Drawing module.")
  try {
    const entry = realpathSync(input)
    if (root) {
      inside(entry, root)
      roots.set(entry, root)
    }
    if (/\.(svg|json)$/i.test(entry)) throw new Failure("invalid-input", "Expected a Drawing module.")
    if (!extension && !/^#![^\r\n]*\bsvgx\b/.test(source(entry, files)))
      throw new Failure("invalid-input", "Expected an svgx shebang.")
    const loader = process.versions.bun ? await import("./bun.js") : await import("./node.js")
    const definition = await loader.drawing(entry, files)
    for (const [file, digest] of files) digests.set(file, digest)
    const paths = new Set([entry])
    for (const path of paths) {
      for (const child of imports.get(path) ?? []) paths.add(child)
      const file = realpathSync(path)
      const digest = digests.get(file)
      if (digest) files.set(file, digest)
    }
    return definition
  } catch (error) {
    if (error instanceof Failure) throw error
    if (!existsSync(input)) throw new Failure("input-read-error", detail(error), 6)
    throw new Failure("module-load-error", detail(error))
  }
}
