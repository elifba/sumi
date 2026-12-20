import { registerHooks } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { extname } from "node:path"
import { transformSync } from "oxc-transform"
import { prelude } from "@roktas/sumi"
import { dependency, source, type Sources } from "./resolve.js"

const inject = Object.fromEntries(prelude.map((name): [string, [string, string]] => [name, ["@roktas/sumi", name]]))

export function register(entry?: string, files: Sources = new Map(), script?: (code: string) => string) {
  const modules = new Set(entry ? [pathToFileURL(entry).href] : [])
  return registerHooks({
    resolve(name, context, next) {
      if (context.parentURL && modules.has(context.parentURL)) {
        if (name === "@roktas/sumi" || name.startsWith("@roktas/sumi/"))
          return next(name, { ...context, parentURL: import.meta.url })
        if (name.startsWith("./") || name.startsWith("../") || name.startsWith("/") || name.startsWith("file:")) {
          const path = dependency(fileURLToPath(context.parentURL), fileURLToPath(new URL(name, context.parentURL)))
          const url = pathToFileURL(path).href
          modules.add(url)
          return { url, shortCircuit: true }
        }
      }
      return next(name, context)
    },
    load(url, context, next) {
      if (!modules.has(url)) {
        if (entry || !url.startsWith("file:") || !url.endsWith(".tsx")) return next(url, context)
        modules.add(url)
      }
      const path = fileURLToPath(url)
      const code = source(path, files)
      const ext = extname(path).toLowerCase()
      if ([".js", ".mjs"].includes(ext)) return { source: code, format: "module", shortCircuit: true }
      if (ext === ".json") return next(url, context)
      const result = transformSync(path, path === entry && script ? script(code) : code, {
        inject,
        lang: ext === ".ts" ? "ts" : "tsx",
        sourceType: "module",
        jsx: { importSource: "@roktas/sumi", development: true },
      })
      if (result.errors.length) throw new SyntaxError(result.errors.map((e) => e.message).join("\n"))
      return { source: result.code, format: "module", shortCircuit: true }
    },
  })
}

export async function drawing(entry: string, files: Sources): Promise<unknown> {
  const start = pathToFileURL(entry).href
  const script = extname(entry) ? undefined : (await import("./script.js")).script
  const hooks = register(entry, files, script)
  try {
    return (await import(start)).default
  } finally {
    hooks.deregister()
  }
}
