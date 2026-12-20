import { script } from "./script.js"
import { registerHooks } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { extname } from "node:path"
import { transformSync } from "oxc-transform"
import { prelude } from "moyo"
import { dependency, source, type Sources } from "./resolve.js"

const inject = Object.fromEntries(prelude.map((name): [string, [string, string]] => [name, ["moyo", name]]))

export async function drawing(entry: string, files: Sources): Promise<unknown> {
  const start = pathToFileURL(entry).href
  const modules = new Set([start])
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (context.parentURL && modules.has(context.parentURL)) {
        if (name === "moyo" || name.startsWith("moyo/")) return next(name, { ...context, parentURL: import.meta.url })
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
      if (!modules.has(url)) return next(url, context)
      const path = fileURLToPath(url)
      const code = source(path, files)
      const ext = extname(path).toLowerCase()
      if ([".js", ".mjs"].includes(ext)) return { source: code, format: "module", shortCircuit: true }
      if (ext === ".json") return next(url, context)
      const result = transformSync(path, path === entry && !ext ? script(code) : code, {
        inject,
        lang: ext === ".ts" ? "ts" : "tsx",
        sourceType: "module",
        jsx: { importSource: "moyo", development: true },
      })
      if (result.errors.length) throw new SyntaxError(result.errors.map((e) => e.message).join("\n"))
      return { source: result.code, format: "module", shortCircuit: true }
    },
  })
  try {
    return (await import(start)).default
  } finally {
    hooks.deregister()
  }
}
