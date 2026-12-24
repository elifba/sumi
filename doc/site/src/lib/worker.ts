import * as sumi from "@roktas/sumi"
import * as jsx from "@roktas/sumi/jsx-runtime"
import { transform } from "sucrase"
import { script } from "./script.js"

const libraries = new Map<string, unknown>([
  ["@roktas/sumi", sumi],
  ["@roktas/sumi/jsx-runtime", jsx],
  ["@roktas/sumi/math", sumi.M],
  ["@roktas/sumi/geometry", sumi.G],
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
    jsxImportSource: "@roktas/sumi",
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
