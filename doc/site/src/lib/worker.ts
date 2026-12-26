import * as sumi from "@elifba/sumi"
import * as core from "@elifba/sumi/core"
import * as math from "@elifba/sumi/math"
import * as geometry from "@elifba/sumi/geometry"
import * as canvas from "@elifba/sumi/canvas"
import * as component from "@elifba/sumi/component"
import * as scene from "@elifba/sumi/scene"
import * as matrix from "@elifba/sumi/matrix"
import * as extension from "@elifba/sumi/extension"
import * as audit from "@elifba/sumi/audit"
import * as derender from "@elifba/sumi/derender"
import * as wire from "@elifba/sumi/wire"
import * as jsx from "@elifba/sumi/jsx-runtime"
import * as jsxDev from "@elifba/sumi/jsx-dev-runtime"
import { transform } from "sucrase"
import { script } from "./svgx.js"

const libraries = new Map<string, unknown>([
  ["@elifba/sumi", sumi],
  ["@elifba/sumi/core", core],
  ["@elifba/sumi/math", math],
  ["@elifba/sumi/geometry", geometry],
  ["@elifba/sumi/canvas", canvas],
  ["@elifba/sumi/component", component],
  ["@elifba/sumi/scene", scene],
  ["@elifba/sumi/matrix", matrix],
  ["@elifba/sumi/extension", extension],
  ["@elifba/sumi/audit", audit],
  ["@elifba/sumi/derender", derender],
  ["@elifba/sumi/wire", wire],
  ["@elifba/sumi/jsx-runtime", jsx],
  ["@elifba/sumi/jsx-dev-runtime", jsxDev],
])

// Keep Prelude names outside module scope so local declarations can shadow them.
function execute(
  source: string,
  modules: Record<string, string>,
  cache = new Map<string, Record<string, unknown>>(),
  filename?: string,
): Record<string, unknown> {
  function load(path: string): unknown {
    if (libraries.has(path)) return libraries.get(path)
    if (/^(?:\.\/)?[\w-]+$/.test(path)) path = "./" + path.replace(/^\.\//, "") + ".svgx"
    if (!Object.hasOwn(modules, path)) throw new Error("Cannot import " + path + " in this example.")
    const loaded = cache.get(path)
    if (loaded) return loaded
    return execute(modules[path], modules, cache, path)
  }
  const { code } = transform(script(source), {
    transforms: ["typescript", "jsx", "imports"],
    jsxRuntime: "automatic",
    jsxImportSource: "@elifba/sumi",
    production: true,
  })
  const entry: Record<string, unknown> = {}
  if (filename) cache.set(filename, entry)
  const compile = new Function(...sumi.prelude, 'return function(require,exports){"use strict";\n' + code + "\n}")
  compile(...sumi.prelude.map((name) => sumi[name]))(load, entry)
  return entry
}

self.addEventListener(
  "message",
  ({ data }) => {
    let result
    try {
      const drawing = execute(data.source, data.modules).default
      function render(profile?: string) {
        const document = sumi.isParametric(drawing) ? drawing(data.params, { style: data.style, profile }) : drawing
        if (!sumi.isSVGDocument(document)) throw new Error("End the example with an SVG drawing.")
        return sumi.exportSVG(document)
      }
      const light = render()
      const dark = sumi.isParametric(drawing) && drawing.profiles.dark ? render("dark") : light
      result = { light, dark }
    } catch (error) {
      result = { error: error instanceof Error ? error.message : String(error) }
    }
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Dedicated workers have no targetOrigin.
    self.postMessage(result)
  },
  { once: true },
)
