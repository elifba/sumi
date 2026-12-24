import { script } from "./script.js"
import { isBuiltin } from "node:module"
import { dirname, extname, resolve as absolute } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import * as sumi from "@roktas/sumi"
import * as runtime from "@roktas/sumi/jsx-runtime"
import * as dev from "@roktas/sumi/jsx-dev-runtime"
import * as core from "@roktas/sumi/core"
import * as matrix from "@roktas/sumi/matrix"
import * as audit from "@roktas/sumi/audit"
import * as canvas from "@roktas/sumi/canvas"
import * as component from "@roktas/sumi/component"
import * as derender from "@roktas/sumi/derender"
import * as extension from "@roktas/sumi/extension"
import * as scene from "@roktas/sumi/scene"
import * as output from "@roktas/sumi/export"
import * as wire from "@roktas/sumi/wire"
import { dependency, historical, source, specifier, type Sources } from "./resolve.js"

type Builder = {
  module(name: string, load: () => { loader: "object"; exports: object } | { loader: "tsx"; contents: string }): void
  onResolve(
    options: { filter: RegExp },
    load: (args: { path: string; importer: string }) => { path: string } | undefined,
  ): void
  onLoad(
    options: { filter: RegExp },
    load: (args: {
      path: string
    }) => { loader: "tsx" | "ts" | "js"; contents: string } | { loader: "object"; exports: object } | undefined,
  ): void
}
type Loader = "ts" | "tsx"
declare const Bun: {
  resolveSync(name: string, parent: string): string
  plugin(options: { name: string; setup: (builder: Builder) => void }): void
  Transpiler: new (options: {
    loader: Loader
    define: Record<string, string>
    tsconfig: { compilerOptions: { jsx: "react" } }
  }) => { transformSync(code: string): string }
}

function imports(code: string, loader: Loader): string {
  // Use Bun's scope analysis only. The plugin still compiles the original automatic JSX, including spread-before-key.
  let marker = "__sumi$"
  while (code.includes(marker)) marker += "$"
  const define = Object.fromEntries(sumi.prelude.map((name) => [name, marker + name + "$"]))
  const probe = new Bun.Transpiler({ loader, define, tsconfig: { compilerOptions: { jsx: "react" } } })
  const result = probe.transformSync(code)
  const names = sumi.prelude.filter((name) => result.includes(marker + name + "$"))
  return names.length ? code + "\nimport { " + names.join(", ") + ' } from "@roktas/sumi";' : code
}

function tsx(path: string, input: string) {
  const resolve = extname(path).toLowerCase() === ".tsx" ? undefined : (name: string) => specifier(path, name)
  const code = script(input, resolve, path)
  return {
    loader: "tsx" as const,
    contents: "/** @jsxImportSource @roktas/sumi */" + imports(code, "tsx"),
  }
}

function located(...[tag, props, key, isStatic, loc, self]: Parameters<typeof dev.jsxDEV>) {
  const { __source, ...rest } = props
  return dev.jsxDEV(tag, rest, key, isStatic, __source ?? loc, self)
}

const modules = {
  "@roktas/sumi": sumi,
  "@roktas/sumi/jsx-runtime": { ...runtime, jsx: located, jsxs: located },
  "@roktas/sumi/jsx-dev-runtime": { ...dev, jsxDEV: located },
  "@roktas/sumi/core": core,
  "@roktas/sumi/math": sumi.M,
  "@roktas/sumi/geometry": sumi.G,
  "@roktas/sumi/matrix": matrix,
  "@roktas/sumi/audit": audit,
  "@roktas/sumi/canvas": canvas,
  "@roktas/sumi/component": component,
  "@roktas/sumi/derender": derender,
  "@roktas/sumi/extension": extension,
  "@roktas/sumi/scene": scene,
  "@roktas/sumi/export": output,
  "@roktas/sumi/wire": wire,
}

// Bun keeps hooks for the lifetime of the process. Each entry owns its source fingerprints.
const locals = new Map<string, Sources>()
Bun.plugin({
  name: "sumi",
  setup(build) {
    for (const [name, exports] of Object.entries(modules)) build.module(name, () => ({ loader: "object", exports }))
    build.onResolve({ filter: /.*/ }, ({ path, importer }) => {
      const files = locals.get(importer)
      if (!files) return
      if (/^file:/i.test(path)) path = fileURLToPath(path)
      else if (!/^(?:\.\.?\/|\/)/.test(path)) {
        if (!historical(importer) || Object.hasOwn(modules, path) || isBuiltin(path)) return
        path = Bun.resolveSync(path, dirname(importer))
      }
      const file = dependency(importer, absolute(dirname(importer), path))
      locals.set(file, files)
      return { path: file }
    })
    build.onLoad({ filter: /.*/ }, ({ path }) => {
      const files = locals.get(path)
      if (!files) return
      const code = source(path, files)
      const ext = extname(path).toLowerCase()
      if (ext === ".ts") return { loader: "ts", contents: imports(code, "ts") }
      if (ext === ".svg") return { loader: "object", exports: { default: code } }
      if (ext === ".js" || ext === ".mjs") return { loader: "js", contents: code }
      if (ext === ".json") return { loader: "object", exports: { default: JSON.parse(code) } }
      if (ext === ".tsx" || ext === ".svgx") return tsx(path, code)
    })
  },
})
export async function drawing(entry: string, files: Sources): Promise<unknown> {
  // Bun skips file hooks on extensionless paths under directories such as v1.2.
  if (!extname(entry) && !locals.has(entry)) {
    Bun.plugin({
      name: "shebang",
      setup(build) {
        build.module(entry, () => tsx(entry, source(entry, files)))
      },
    })
  }
  locals.set(entry, files)
  return (await import(pathToFileURL(entry).href)).default
}
