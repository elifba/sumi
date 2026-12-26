import { globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { guides, guidePath, sectionId } from "./src/lib/guides.ts"
import { context, groupCode, reference } from "./src/lib/reference.ts"
import { title } from "./src/lib/title.ts"

const site = "https://sumi.alef.tr"
const skillPath = "/skills/sumi/"
const code = (language: string, text: string) => "```" + language + "\n" + text.trimEnd() + "\n```"
const link = (name: string, path: string) => "[" + name + "](" + site + path + ")"
const list = (items: string[]) => items.map((item) => "- " + item).join("\n")

function rewriteTarget(href: string): string {
  if (/^https?:\/\//.test(href)) return href
  const path = href.split("#")[0]!
  if (path.startsWith("/examples/") && path.endsWith("/")) return site + path.slice(0, -1) + ".svgx"
  if ((path.startsWith("/docs/") || path === "/api/") && path.endsWith("/")) return site + path + "index.md"
  return new URL(href, site).href
}

function rewriteLinks(prose: string): string {
  return prose.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label: string, href: string) => {
    return "[" + label + "](" + rewriteTarget(href) + ")"
  })
}

export function publish(root: string, examples: { name: string; source: string }[]) {
  function save(path: string, body: string) {
    const file = join(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, body.trimEnd() + "\n")
  }
  const summary =
    "> Sumi builds deterministic SVG from TypeScript, TSX and SVGX. Use the SVGX Prelude for layout, M for scalar math, G for geometry and Scene for inspection."
  const resources = [
    link("Sumi skill", skillPath + "SKILL.md") + " — Start here. Follow the links for your task.",
    link("API reference", "/api/index.md"),
    link("Full guide with example sources", "/llms-full.txt"),
  ]
  const contents = guides.map((guide) => link(guide.title, guidePath(guide.name) + "index.md") + " — " + guide.summary)
  const sources = examples.map(({ name }) => link(title(name), "/examples/" + name + ".svgx"))
  const index = [
    "# Sumi",
    summary,
    "## Guides",
    list(contents),
    "## Reference",
    list(resources),
    "## Examples",
    list(sources),
  ].join("\n\n")
  save("/llms.txt", index)
  save("/docs/index.md", index)

  const skill = join(root, skillPath)
  const read = (file: string) => readFileSync(join(skill, file), "utf8").trimEnd()
  const full = ["# Sumi", summary]
  for (const file of ["SKILL.md", ...globSync("references/*.md", { cwd: skill }).toSorted()]) {
    const body = read(file)
      .replace(/^---\n[\s\S]*?\n---\n+/, "")
      .replace(/^# Sumi$/m, "# Sumi skill")
      .replace(/^#+ /gm, (heading) => "#" + heading)
      .replace(/```[\s\S]*?```|`[^`\n]*`|\]\(([^)]+)\)/g, (match, href) =>
        href ? "](" + new URL(href, site + skillPath + file).href + ")" : match,
      )
    full.push(body)
  }
  for (const file of globSync("examples/*.svgx", { cwd: skill }).toSorted()) {
    full.push("### " + file, code("tsx", read(file)))
  }
  const topics = guides.map((guide) => {
    const href = guidePath(guide.name)
    const page = [guide.title, guide.summary]
    if (guide.intro) page.push(rewriteLinks(guide.intro))
    if (guide.resources)
      page.push(
        list(
          guide.resources.map(
            ({ name, href: url, text }) => "[" + name + "](" + new URL(url, site).href + ") — " + text,
          ),
        ),
      )
    const sections = guide.sections.map((part) => {
      page.push("## " + part.title)
      if (part.lead?.length) {
        for (const paragraph of part.lead) page.push(rewriteLinks(paragraph))
      } else {
        page.push(rewriteLinks(part.text))
      }
      if (part.code) page.push(code(part.language ?? "tsx", part.code))
      if (part.example) page.push(link(title(part.example) + " source", "/examples/" + part.example + ".svgx"))
      if (part.notes?.length) {
        for (const note of part.notes) {
          if (typeof note === "string") page.push(rewriteLinks(note))
          else page.push(list(note.map(([term, desc]) => "`" + term + "` — " + rewriteLinks(desc))))
        }
      }
      return { title: part.title, href: href + "#" + sectionId(part) }
    })
    const body = page.join("\n\n")
    save(href + "index.md", "# " + body)
    full.push("## " + body.replaceAll("\n## ", "\n### "))
    return { title: guide.title, summary: guide.summary, href, sections }
  })
  const api = [
    "API Reference",
    "SVGX supplies the Prelude. In TypeScript, import G and M from @elifba/sumi. These examples share the following inputs.",
    code("tsx", context),
  ]
  for (const { task, name, description, usage, example } of reference) {
    const setup = groupCode[task]
    api.push("## " + name, description)
    if (setup && setup.startsWith("import ")) api.push(code("tsx", setup))
    api.push(code("tsx", usage))
    if (example) api.push(link(title(example), "/examples/" + example + ".svgx"))
  }
  const text = api.join("\n\n")
  save("/api/index.md", "# " + text)
  full.push(
    "## " + text.replaceAll("\n## ", "\n### "),
    "## Example Sources",
    "Save each module with the file name shown. Keep sibling imports in the same directory.",
  )
  for (const { name, source } of examples) full.push("### " + name + ".svgx", code("tsx", source))
  save("/llms-full.txt", full.join("\n\n"))
  return topics
}
