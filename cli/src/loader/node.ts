import { createRequire, registerHooks } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { extname } from "node:path"
import { transformSync } from "oxc-transform"
import { prelude } from "@roktas/sumi"
import { dependency, source, specifier, type Sources } from "./resolve.js"

const local = createRequire(import.meta.url)
const inject = Object.fromEntries(prelude.map((name): [string, [string, string]] => [name, ["@roktas/sumi", name]]))

export function register(entry?: string, files: Sources = new Map()) {
  const modules = new Set(entry ? [pathToFileURL(entry).href] : [])
  return registerHooks({
    resolve(name, context, next) {
      if (context.parentURL && modules.has(context.parentURL)) {
        if (name === "@roktas/sumi" || name.startsWith("@roktas/sumi/"))
          return next(name, { ...context, parentURL: import.meta.url })
        const parent = fileURLToPath(context.parentURL)
        name = specifier(parent, name)
        if (name.startsWith("./") || name.startsWith("../") || name.startsWith("/") || name.startsWith("file:")) {
          const path = dependency(parent, fileURLToPath(new URL(name, context.parentURL)))
          const url = pathToFileURL(path).href
          modules.add(url)
          return { url, shortCircuit: true }
        }
      }
      return next(name, context)
    },
    load(url, context, next) {
      if (!modules.has(url)) {
        if (entry || !url.startsWith("file:") || !/\.(?:tsx|svgx)$/i.test(url)) return next(url, context)
        modules.add(url)
      }
      const path = fileURLToPath(url)
      const code = source(path, files)
      const ext = extname(path).toLowerCase()
      if (ext === ".svg")
        return { source: "export default " + JSON.stringify(code), format: "module", shortCircuit: true }
      if ([".js", ".mjs"].includes(ext)) return { source: code, format: "module", shortCircuit: true }
      if (ext === ".json") return { format: "json", source: code, shortCircuit: true }
      const implicit = ext === ".svgx" || !ext
      const mapped = implicit ? (local("./script.js") as typeof import("./script.js")).project(code, true) : undefined
      const result = transformSync(path, mapped?.text ?? code, {
        inject,
        lang: ext === ".ts" ? "ts" : "tsx",
        sourceType: "module",
        jsx: { importSource: "@roktas/sumi", development: true },
      })
      if (result.errors.length) throw new SyntaxError(result.errors.map((e) => e.message).join("\n"))
      return { source: mapped?.finish ? mapped.finish(result.code) : result.code, format: "module", shortCircuit: true }
    },
  })
}

export async function drawing(entry: string, files: Sources): Promise<unknown> {
  const start = pathToFileURL(entry).href
  const hooks = register(entry, files)
  try {
    return (await import(start)).default
  } finally {
    hooks.deregister()
  }
}
