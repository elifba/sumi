import assert from "node:assert/strict"
import type { Token } from "./src/lib/highlight.ts"
import { gallery } from "./src/lib/gallery.ts"
import { publish } from "./publish.ts"
import { preludeTasks, reference, typecheckHeader } from "./src/lib/reference.ts"
import { cwd, run } from "./setup.ts"
import { cpSync, existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { canvasOf, hashes, isParametric, prelude, renderSVG } from "../../.local/var/js/build/lib/index.js"
import manifest from "../../package.json" with { type: "json" }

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
cpSync(resolve(engine, "cli/loader/svgx.js"), resolve(cwd, "src/lib/svgx.js"))
const { script } = await import(resolve(engine, "cli/loader/svgx.js"))
const { specifier } = await import(resolve(engine, "cli/loader/resolve.js"))
const { parse: parseAST } = await import(resolve(cwd, "node_modules/@babel/parser/lib/index.js"))

const files = globSync("*.svgx", { cwd: "doc/examples" }).toSorted()
assert.deepEqual(
  files,
  Object.keys(gallery)
    .map((name) => name + ".svgx")
    .toSorted(),
)
const entries = []
const { highlight, xml }: typeof import("./src/lib/highlight.ts") = await import(resolve(cwd, "src/lib/highlight.ts"))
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

function favicon(curve: string): string {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="-4 -4 68 68" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision">',
    "  <style>",
    "    svg {",
    "      color-scheme: light dark;",
    "      color: light-dark(oklch(42.0914% 0.193453 328.3634), oklch(83.6851% 0.064657 70.6014));",
    "      @media (32px &lt; width &lt;= 64px) {",
    "        stroke-width: 5;",
    "      }",
    "      @media (width &lt;= 32px) {",
    "        stroke-width: 6;",
    "      }",
    "    }",
    "    #shadow {",
    "      opacity: 0.35;",
    "      @media (prefers-color-scheme: dark) {",
    "        opacity: 0.2;",
    "      }",
    "    }",
    "  </style>",
    "  <defs>",
    `    <path id="curve" d="${curve}" />`,
    "  </defs>",
    '  <use id="shadow" href="#curve" transform="matrix(-1 0 0 1 60 0)" />',
    '  <use id="mark" href="#curve" />',
    "</svg>",
    "",
  ].join("\n")
}

function memberName(node: Record<string, unknown>): string | null {
  if (node.type === "Identifier" || node.type === "JSXIdentifier") return String(node.name)
  if (
    (node.type === "MemberExpression" || node.type === "JSXMemberExpression") &&
    !node.computed &&
    node.object &&
    node.property
  ) {
    const head = memberName(node.object as Record<string, unknown>)
    const tail = memberName(node.property as Record<string, unknown>)
    return head && tail ? head + "." + tail : null
  }
  return null
}

// Collect real AST usages so substring matches (e.g. `size` inside `Scene().size` or `{ size }`) cannot false-pass.
function collectUsages(source: string) {
  const ast = parseAST(script(source), { sourceType: "module", plugins: ["typescript", "jsx"] })
  const identifiers = new Set<string>()
  const members = new Set<string>()
  const methods = new Set<string>()
  const jsxTags = new Set<string>()

  function walk(node: unknown, parent?: Record<string, unknown>, key?: string) {
    if (!node || typeof node !== "object") return
    if (Array.isArray(node)) {
      for (const item of node) walk(item, parent, key)
      return
    }
    const rec = node as Record<string, unknown>
    const type = rec.type
    if (type === "JSXOpeningElement" && rec.name) {
      const tag = memberName(rec.name as Record<string, unknown>)
      if (tag) jsxTags.add(tag)
    } else if (type === "MemberExpression" && !rec.computed && rec.property) {
      const prop = rec.property as Record<string, unknown>
      if (prop.type === "Identifier") methods.add(String(prop.name))
      const chain = memberName(rec)
      if (chain) members.add(chain)
      walk(rec.object, rec, "object")
      return
    } else if (type === "Identifier") {
      const skip =
        (parent?.type === "ObjectProperty" && key === "key" && !parent.computed) ||
        (parent?.type === "ObjectMethod" && key === "key" && !parent.computed) ||
        (parent?.type === "ImportSpecifier" && key === "imported") ||
        (parent?.type === "TSTypeReference" && key === "typeName")
      if (!skip) identifiers.add(String(rec.name))
    }
    for (const [k, v] of Object.entries(rec)) {
      if (k === "loc" || k === "start" || k === "end" || k === "tokens" || k === "comments") continue
      walk(v, rec, k)
    }
  }
  walk(ast)
  return { identifiers, members, methods, jsxTags }
}

mkdirSync(resolve(cwd, "static/examples"), { recursive: true })
for (const file of files) {
  cpSync(resolve("doc/examples", file), resolve(cwd, "static/examples", file))
  const name = file.slice(0, -5)
  const source = readFileSync("doc/examples/" + file, "utf8")
  assert.doesNotMatch(source, /\S\n(?:<SVG\b|SVG\()/, file + " needs a blank line before the Drawing.")
  const { default: example } = await import("../examples/" + file)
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
  if (name === "logo") {
    const curve = light.ids.get("curve")?.attrs.d
    assert(curve, "logo.svgx must define #curve.")
    writeFileSync(resolve(cwd, "static/favicon.svg"), favicon(curve))
  }
  entries.push({
    name,
    source,
    params: Object.entries(example.params).map(([key, field]) => ({ name: key, ...field })),
    style: Object.entries(example.style).map(([key, field]) => {
      const entry = field as { kind: string; default: unknown; options?: readonly string[] }
      return {
        name: key,
        kind: entry.kind,
        light: entry.default,
        dark: profile[key] ?? entry.default,
        ...(entry.options ? { options: entry.options } : {}),
      }
    }),
  })
}
const save = (name: string, data: unknown) =>
  writeFileSync(resolve(cwd, "src/lib/" + name + ".json"), JSON.stringify(data))
save("listings", { listings, tokens })
save("rosette", highlight(readFileSync("doc/examples/rosette.svgx", "utf8")))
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
  new Set(reference.filter((item) => preludeTasks.has(item.task)).map((item) => item.name.split(".")[0])),
  new Set(prelude),
)
const usageCache = new Map<string, ReturnType<typeof collectUsages>>()
for (const { name, example, usage } of reference) {
  if (!example) continue
  const source = siblings.get("./" + example + ".svgx")
  assert(source, "Missing example " + example)
  const found = usageCache.get(example) ?? collectUsages(source)
  usageCache.set(example, found)
  const isJSX = usage.startsWith("<")
  let matched = false
  if (isJSX) {
    matched = found.jsxTags.has(name) || (name === "SVG" && found.identifiers.has(name))
  } else if (name.startsWith("path.") || name.startsWith("scene.")) {
    matched = found.methods.has(name.slice(name.indexOf(".") + 1))
  } else if (name.includes(".")) {
    matched = found.members.has(name)
  } else {
    matched = found.identifiers.has(name)
  }
  assert(matched, example + " must actually use " + name)
}
const checks = [typecheckHeader, ...reference.map(({ usage }, i) => "const entry" + i + " = (" + usage + ")")]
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
