import assert from "node:assert/strict"
import type { Token } from "./site/src/lib/highlight.ts"
import { gallery } from "./site/src/lib/gallery.ts"
import { publish } from "./site/agents.ts"
import { context, reference } from "./site/src/lib/reference.ts"
import { cwd, run } from "./site/setup.ts"
import { cpSync, existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { canvasOf, hashes, isParametric, prelude, renderSVG } from "@elifba/sumi"
import manifest from "#manifest" with { type: "json" }

for (const name of ["vite.config.js", "tsconfig.json", "src", "static"]) {
  const target = resolve(cwd, name)
  rmSync(target, { force: true, recursive: true })
  const source = resolve("doc/site", name)
  if (existsSync(source)) cpSync(source, target, { recursive: true })
}
const engine = resolve(cwd, "node_modules/@elifba/sumi")
rmSync(engine, { force: true, recursive: true })
mkdirSync(engine, { recursive: true })
run("tar", "-xf", "../pkg/elifba-sumi-" + manifest.version + ".tgz", "-C", engine, "--strip-components=1")
cpSync(resolve(engine, "skills/sumi"), resolve(cwd, "static/skills/sumi"), { recursive: true })
// Use ustar to keep macOS resource forks out of the download.
run("tar", "--format=ustar", "-czf", "static/skills/sumi.tar.gz", "-C", "static/skills", "sumi")
cpSync(resolve(engine, "cli/loader/script.js"), resolve(cwd, "src/lib/script.js"))
const { script } = await import(resolve(engine, "cli/loader/script.js"))
const { specifier } = await import(resolve(engine, "cli/loader/resolve.js"))

const files = globSync("*.svgx", { cwd: "doc/examples" }).toSorted()
assert.deepEqual(
  files,
  Object.keys(gallery)
    .map((name) => name + ".svgx")
    .toSorted(),
)
const entries = []
const { highlight, xml }: typeof import("./site/src/lib/highlight.ts") = await import(
  resolve(cwd, "src/lib/highlight.ts")
)
const listings: Record<string, { svgx: number[]; light: number[]; dark: number[] }> = {}
const tokens: Token[] = []
const indices = new Map<string, number>()

// Share repeated tokens across the gallery without shipping the parsers to the landing page.
function encode(source: string, parser?: typeof xml): number[] {
  const ids = highlight(source, parser).map((token) =>
    indices.getOrInsertComputed(JSON.stringify(token), () => tokens.push(token) - 1),
  )
  assert.equal(ids.map((id) => tokens[id]!.text).join(""), source)
  return ids
}

mkdirSync(resolve(cwd, "static/examples"), { recursive: true })
for (const file of files) {
  cpSync(resolve("doc/examples", file), resolve(cwd, "static/examples", file))
  const name = file.slice(0, -5)
  const source = readFileSync("doc/examples/" + file, "utf8")
  assert.doesNotMatch(source, /\S\n(?:<SVG\b|SVG\()/, file + " needs a blank line before the Drawing.")
  const { default: example } = await import("./examples/" + file)
  assert(isParametric(example) && example.profiles.dark, file + " needs a dark Profile.")
  const profile = example.profiles.dark
  const light = renderSVG(example())
  const dark = renderSVG(example({}, { profile: "dark" }))
  const a = await hashes(light, canvasOf(light.original))
  const b = await hashes(dark, canvasOf(dark.original))
  assert.equal(a.geometryHash, b.geometryHash, file)
  assert.notEqual(a.styleHash, b.styleHash, file)
  function saveDrawing(suffix: string, tree: typeof light) {
    const { svg } = tree
    writeFileSync(resolve(cwd, "static/examples/" + name + suffix + ".svg"), svg)
    return encode(svg, xml)
  }
  listings[name] = { svgx: encode(source), light: saveDrawing("", light), dark: saveDrawing(".dark", dark) }
  entries.push({
    name,
    source,
    params: Object.entries(example.params).map(([key, field]) => ({ name: key, ...field })),
    style: Object.entries(example.style).map(([key, field]) => {
      return { name: key, kind: field.kind, light: field.default, dark: profile[key] ?? field.default }
    }),
  })
}
const save = (name: string, data: unknown) =>
  writeFileSync(resolve(cwd, "src/lib/" + name + ".json"), JSON.stringify(data))
save("listings", { listings, tokens })
save("topics", publish(resolve(cwd, "static"), entries))
const siblings = new Map(entries.map(({ name, source }) => ["./" + name + ".svgx", source]))
save(
  "examples",
  entries.map((entry) => {
    const modules: Record<string, string> = {}
    const pending = new Set(["./" + entry.name + ".svgx"])
    for (const file of pending) {
      const source = siblings.get(file)
      if (source === undefined) continue
      if (file !== "./" + entry.name + ".svgx") modules[file] = source
      script(source, (value: string) => {
        const path = specifier("doc/examples/" + file, value)
        if (siblings.has(path)) pending.add(path)
        return path
      })
    }
    return { ...entry, modules }
  }),
)
assert.equal(new Set(reference.map((item) => item.name)).size, reference.length)
assert.deepEqual(
  new Set(reference.filter((item) => item.task !== "Paths").map((item) => item.name.split(".")[0])),
  new Set(prelude),
)
for (const { name, example } of reference) {
  if (!example) continue
  const source = siblings.get("./" + example + ".svgx")
  assert(source?.includes(name.replace(/^path\./, ".")), example + " must use " + name)
}
const checks = [
  'import type {} from "@elifba/sumi/prelude"',
  context,
  ...reference.map(({ usage }, i) => "const entry" + i + " = (" + usage + ")"),
]
writeFileSync(resolve(cwd, "reference.tsx"), checks.join("\n"))
run(
  "node_modules/typescript/bin/tsc",
  "--ignoreConfig",
  "--noEmit",
  "--strict",
  "--skipLibCheck",
  "--module",
  "nodenext",
  "--jsx",
  "react-jsx",
  "--jsxImportSource",
  "@elifba/sumi",
  "reference.tsx",
)
run("node_modules/vite/bin/vite.js", "build")
run("node_modules/svelte-check/bin/svelte-check", "--tsconfig", "./tsconfig.json")
