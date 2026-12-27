import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { globSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { createRequire } from "node:module"
import type { Browser, Page } from "playwright"
import {
  choiceValues,
  fieldInputKind,
  fieldKey,
  parseForm,
  type FieldMeta,
  type StyleFieldMeta,
} from "./src/lib/form.ts"

const { chromium }: typeof import("playwright") = createRequire(import.meta.url)(
  "../../.local/var/js/node_modules/playwright",
)

let browser: Browser
before(async () => {
  browser = await chromium.launch()
})
after(async () => {
  await browser.close()
})

async function open(javaScriptEnabled = true) {
  const page = await browser.newPage({
    javaScriptEnabled,
    baseURL: "https://site.test",
    viewport: { width: 360, height: 800 },
  })
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url())
    assert.equal(url.origin, "https://site.test")
    const path = join(".local/var/js/site/build", url.pathname, url.pathname.endsWith("/") ? "index.html" : "")
    return route.fulfill({ path })
  })
  page.setDefaultTimeout(8000)
  return page
}

function svg(name: string, ...flags: string[]) {
  return execFileSync(".local/var/js/build/cli/svgx/index.js", ["doc/examples/" + name + ".svgx", ...flags], {
    encoding: "utf8",
  })
}
async function run(page: Page) {
  await page.getByRole("button", { name: "Run" }).click()
  await page.waitForFunction(() => !document.querySelector("fieldset")?.disabled)
}
async function download(page: Page) {
  const result = page.waitForEvent("download")
  await page.getByRole("link", { name: "Download SVG" }).click()
  return readFileSync(await (await result).path(), "utf8")
}

const build = ".local/var/js/site/build"
const read = (file: string) => readFileSync(join(build, file), "utf8")

test("Agent documents publish the skill, guides and runnable example sources together", () => {
  const skill = read("skills/sumi/SKILL.md")
  const index = read("llms.txt")
  const full = read("llms-full.txt")
  const files = globSync("**/*.{md,svgx}", { cwd: "etc/agents/skills/sumi" })
  const archive = join(build, "skills/sumi.tar.gz")
  assert.ok(read("docs/agents/index.html").includes('href="/skills/sumi.tar.gz"'))
  assert.ok(full.includes("## Sumi skill"))
  // Verify the Geometry guide Markdown contains the full definition-list prose, not only one-line summaries.
  assert.ok(read("docs/geometry/index.md").includes("`M.lerpAngle` follows the shorter turn"))
  assert.ok(read("docs/geometry/index.md").includes("`raised.ticks({ step: 6, length: 4 })`"))
  for (const file of files) {
    const source = readFileSync(join("etc/agents/skills/sumi", file), "utf8")
    assert.equal(read("skills/sumi/" + file), source, file)
    assert.equal(execFileSync("tar", ["-xOf", archive, "sumi/" + file], { encoding: "utf8" }), source, file)
    if (file === "SKILL.md") continue
    assert.ok(skill.includes("](" + file + ")"), file)
    if (file.endsWith(".svgx")) assert.ok(full.includes(source.trim()), file)
    else assert.ok(full.includes("#" + source.split("\n")[0]), file)
  }
  for (const [, target] of full.matchAll(/\]\(https:\/\/sumi\.alef\.tr\/([^)]+)\)/g))
    assert.ok(read(target!.split("#")[0]!).length, target)
  const links = new Set([...index.matchAll(/\]\(https:\/\/sumi\.alef\.tr\/([^)]+)\)/g)].map((match) => match[1]!))
  for (const link of links) assert.ok(read(link.split("#")[0]!).length, link)
  for (const file of globSync("*.svgx", { cwd: "doc/examples" })) {
    assert.ok(links.has("examples/" + file), file)
    assert.ok(full.includes(readFileSync(join("doc/examples", file), "utf8").trim()), file)
  }
})

test("Docs link to narrow-screen guides and search finds Bézier without accents", async () => {
  const page = await open()
  await page.goto("/docs/")
  const guides = await page.locator("section h2 a").evaluateAll((links) => links.map((a) => a.getAttribute("href")!))
  assert.ok(guides.includes("/docs/math/") && guides.includes("/docs/geometry/") && guides.includes("/docs/agents/"))
  for (const guide of [...guides, "/api/"]) {
    await page.goto(guide)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), guide)
  }
  await page.goto("/docs/geometry/")
  const docsLink = page.getByRole("navigation", { name: "Guides" }).getByRole("link", { name: "Docs", exact: true })
  assert.equal(await docsLink.getAttribute("href"), "/docs/")
  assert.equal(await docsLink.locator("svg").count(), 1)
  assert.equal((await docsLink.textContent())?.trim(), "")
  for (const [path, field] of [
    ["/docs/drawing/", "Radius"],
    ["/docs/layout/", "Span"],
    ["/docs/math/", "Fraction"],
    ["/docs/geometry/", "Rise"],
    ["/docs/inspect/", "Rise"],
  ] as const) {
    await page.goto(path)
    const controls = await page
      .locator("main section strong.control")
      .evaluateAll((items) =>
        items.map((el) => ({ text: el.textContent?.trim(), hasIcon: el.querySelectorAll("svg").length === 1 })),
      )
    assert.ok(
      controls.some((item) => item.text === "Parameters" && item.hasIcon) &&
        controls.some((item) => item.text === "Run" && item.hasIcon),
      path,
    )
    const paramLabel = page.locator("main section strong:not(.control)").filter({ hasText: field }).first()
    assert.equal(await paramLabel.locator("svg").count(), 0, path + " " + field)
  }
  await page.goto("/docs/drawing/")
  const iconControls = await page.locator("main section strong.control").evaluateAll((items) =>
    items.map((el) => {
      const svgEl = el.querySelector("svg")!
      const svgRect = svgEl.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(el.lastChild!)
      const textRect = range.getBoundingClientRect()
      return {
        text: el.textContent?.trim(),
        color: getComputedStyle(svgEl).color,
        height: svgRect.height,
        bottom: svgRect.bottom,
        mid: (svgRect.top + svgRect.bottom) / 2,
        textBottom: textRect.bottom,
        textMid: (textRect.top + textRect.bottom) / 2,
      }
    }),
  )
  const paramsIcon = iconControls.find((item) => item.text === "Parameters")
  const runIcon = iconControls.find((item) => item.text === "Run")
  assert.ok(paramsIcon && runIcon)
  assert.equal(paramsIcon.color, runIcon.color)
  assert.ok(paramsIcon.height >= 16, `expected enlarged inline icon, got ${paramsIcon.height}`)
  for (const item of [paramsIcon, runIcon]) {
    assert.ok(
      item.bottom <= item.textBottom + 1,
      `expected ${item.text} icon bottom (${item.bottom}) <= text bottom + 1 (${item.textBottom + 1})`,
    )
    assert.ok(
      Math.abs(item.mid - item.textMid) <= 2,
      `expected ${item.text} icon mid (${item.mid}) within 2px of text mid (${item.textMid})`,
    )
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.match(read("docs/drawing/index.md"), /\*\*Parameters\*\*.*\*\*Radius\*\*.*\*\*Run\*\*/)
  assert.doesNotMatch(read("docs/drawing/index.md"), /<svg|<strong/)
  await page.setViewportSize({ width: 1200, height: 900 })
  const leadWidths = await page.locator("main section p.lead").evaluateAll((items) =>
    items.map((el) => ({
      lead: el.getBoundingClientRect().width,
      section: el.parentElement!.getBoundingClientRect().width,
    })),
  )
  assert.ok(leadWidths.length > 0)
  for (const item of leadWidths) {
    assert.ok(Math.abs(item.lead - item.section) <= 1, `expected full-width lead (${item.lead} vs ${item.section})`)
  }
  const toolbarButtons = await page
    .locator(".bar:has([role='tablist']) button:is([aria-label='SVGX'], [aria-label='Parameters'], [aria-label='Run'])")
    .evaluateAll((buttons) =>
      buttons.map((b) => {
        const svgEl = b.querySelector("svg")!
        const rect = svgEl.getBoundingClientRect()
        return {
          label: b.getAttribute("aria-label"),
          text: b.textContent?.trim() ?? "",
          w: Math.round(rect.width),
          h: Math.round(rect.height),
        }
      }),
    )
  assert.deepEqual(toolbarButtons, [
    { label: "SVGX", text: "", w: 20, h: 20 },
    { label: "Parameters", text: "", w: 20, h: 20 },
    { label: "Run", text: "", w: 20, h: 20 },
  ])
  await page.getByRole("searchbox").fill("bezier")
  await page.locator('form a[href="/examples/bezier/"]').click()
  await page.waitForURL("**/examples/bezier/")
  assert.equal(await page.title(), "Bézier · Sumi")
  await page.close()
})

test("Browser examples match svgx", async () => {
  const page = await open()
  for (const file of globSync("*.svgx", { cwd: "doc/examples" })) {
    const name = file.slice(0, -5)
    await page.emulateMedia({ colorScheme: "light" })
    await page.goto("/examples/" + name + "/")
    await run(page)
    assert.match(await page.getByRole("status").innerText(), /Preview updated/, name)
    assert.equal(await download(page), svg(name), name)
    const light = await page.locator("a[download]").getAttribute("href")
    await page.emulateMedia({ colorScheme: "dark" })
    await page.waitForFunction((previous) => {
      const link = document.querySelector<HTMLAnchorElement>("a[download]")!
      const image = document.querySelector<HTMLImageElement>("picture img")!
      return link.href !== previous && image.complete && image.currentSrc === link.href
    }, light)
    assert.equal(await download(page), svg(name, "--profile=dark"), name)
  }
  await page.close()
})

test("Heart exposes the depth of its two quadratic curves in the API example", async () => {
  const page = await open()
  await page.goto("/api/#path.quadratic")
  const entry = page.getByRole("article", { name: "path.quadratic" })
  await entry.getByRole("button", { name: "Heart example" }).click()
  await entry.getByRole("tab", { name: "Parameters" }).click()
  await entry.getByRole("spinbutton", { name: /Depth/ }).fill("30")
  await run(page)
  const result = await download(page)
  assert.equal(result, svg("heart", "--set", "depth=30"))
  assert.match(result, /Q 90 50 50 65 Q 10 50 10 35 Z/)
  await page.close()
})

test("The geometry guide edits the arch independently of the dial", async () => {
  const page = await open()
  await page.goto("/")
  await page.getByRole("link", { name: "Geometry", exact: true }).first().click()
  const arch = page.getByRole("region", { name: "Bézier Curves" })
  await arch.getByRole("tab", { name: "Parameters" }).click()
  await arch.getByRole("spinbutton", { name: /Rise/ }).fill("12")
  await arch.getByRole("button", { name: "Run" }).click()
  await arch.getByRole("status").filter({ hasText: "rise 12" }).waitFor()
  assert.equal(
    await page.getByRole("region", { name: "Dial Angles" }).getByRole("status").innerText(),
    "Original preview",
  )
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.close()
})

test("The guide snippets run together as one SVGX drawing", async () => {
  const page = await open()
  await page.goto("/docs/geometry/")
  const snippets = await page.locator("main > section > pre code").allTextContents()
  assert.equal(snippets.length, 7)
  const editor = page.getByRole("region", { name: "Bézier Curves" })
  const source = editor.getByLabel("SVGX source")
  await source.click()
  await source.fill(
    [
      ...snippets,
      `if (!aligned || distance !== 144 || mismatch !== 0 || Math.abs(turn) !== 180 ||
    preview.afterBounds.y !== 10 || preview.affected.length !== 2) throw Error("Unexpected geometry")`,
      "sheet",
    ].join("\n"),
  )
  await editor.getByRole("button", { name: "Run" }).click()
  await editor.getByRole("status").filter({ hasText: "Preview updated" }).waitFor()
  await page.close()
})

test("A saved theme selects the drawing and preserves explicit edits", async () => {
  const page = await open()
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto("/examples/#dots")
  const toggle = page.getByRole("button", { name: "Dark theme" })
  const card = page.getByRole("article", { name: "Dots", exact: true })
  await toggle.click()
  await page.waitForFunction(() =>
    document.querySelector<HTMLImageElement>("#dots img")?.currentSrc.endsWith("/dots.dark.svg"),
  )
  await card.getByRole("tab", { name: "SVG", exact: true }).click()
  assert.equal(await card.locator("code").textContent(), svg("dots", "--profile=dark"))
  await page.goto("/examples/dots/")
  await page.getByRole("tab", { name: "Parameters" }).click()
  const link = page.getByRole("link", { name: "Download SVG" })
  const color = page.getByLabel("Ink", { exact: true })
  assert.equal(await color.inputValue(), "#e5c39c")
  assert.equal(await link.getAttribute("href"), "/examples/dots.dark.svg")
  await color.fill("#de1234")
  await page.getByRole("spinbutton", { name: /Gap/ }).fill("12")
  await run(page)
  const edited = svg("dots", "--set=gap=12", "--style=ink=#de1234")
  assert.equal(await download(page), edited)
  await toggle.click()
  assert.equal(await color.inputValue(), "#de1234")
  assert.equal(await download(page), edited)
  await page.getByRole("button", { name: "Reset" }).click()
  assert.equal(await color.inputValue(), "#800080")
  assert.equal(await link.getAttribute("href"), "/examples/dots.svg")
  await toggle.click()
  assert.equal(await color.inputValue(), "#e5c39c")
  await page.getByRole("button", { name: "Reset" }).click()
  assert.equal(await color.inputValue(), "#e5c39c")
  await page.close()
})

test("Tile.rows keeps the first row and fits only complete practice rows", async () => {
  const page = await open()
  await page.emulateMedia({ colorScheme: "dark" })
  await page.goto("/api/#Tile.rows")
  const entry = page.getByRole("article", { name: "Tile.rows", exact: true })
  await entry.getByRole("button", { name: "Arches example" }).click()
  await entry.getByRole("tab", { name: "Parameters" }).click()
  const span = entry.getByRole("spinbutton", { name: /Span/ })
  for (const [height, rows] of [
    [45, 0],
    [46, 1],
    [106, 4],
  ] as const) {
    await span.fill(String(height))
    await run(page)
    const result = await download(page)
    assert.equal(result.match(/href="#arch"/g)?.length, 8 * (1 + rows))
    assert.equal(result, svg("arches", "--profile=dark", "--set=span=" + height))
  }
  await page.close()
})

test("Find Tile.X, change a parameter and recover from invalid input", async () => {
  const page = await open()
  await page.goto("/")
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "API" }).click()
  await page.getByRole("heading", { name: "API Reference", level: 1 }).waitFor()
  const indexes = page.getByRole("navigation", { name: "Alphabetical Index" })
  const names = await page.locator("article h3").allTextContents()
  assert.deepEqual(
    names,
    names.toSorted((a, b) => a.localeCompare(b, "en")),
  )
  assert(names.includes("param.enum") && names.includes("param.discrete"))
  const letters = [...new Set(names.map((name) => name.charAt(0).toUpperCase()))]
  assert.equal(await indexes.count(), 1)
  assert.deepEqual(await indexes.first().getByRole("link").allTextContents(), letters)
  await indexes.first().getByRole("link", { name: "T", exact: true }).click()
  await page.waitForURL("**/api/#letter-t")
  assert(await page.locator("#letter-t").evaluate((h) => h.getBoundingClientRect().top < innerHeight))
  await indexes.first().getByRole("link", { name: "A", exact: true }).click()
  await page.waitForURL("**/api/#letter-a")
  const index = page.getByRole("navigation", { name: "API by Task" })
  assert.equal(await index.locator(".links a").count(), await page.getByRole("article").count())
  assert.equal(await index.locator('p a[href="#G.path"]').count(), 1)
  await index.getByRole("link", { name: "Tile.X", exact: true }).click()
  await page.waitForURL("**/api/#Tile.X")
  await page.setViewportSize({ width: 1440, height: 900 })
  const tile = page.getByRole("article", { name: "Tile.X" })
  const [line, icon] = await tile.locator("code, .icon").evaluateAll((items) =>
    items.map((item) => {
      const box = item.getBoundingClientRect()
      return box.y + box.height / 2
    }),
  )
  assert(line !== undefined && icon !== undefined)
  assert(Math.abs(line - icon) < 2)
  const toggle = tile.getByRole("button", { name: "Dots example" })
  await toggle.click()
  assert.equal(await toggle.getAttribute("aria-expanded"), "true")
  assert.equal(new URL(page.url()).pathname, "/api/")
  await page.setViewportSize({ width: 768, height: 1024 })
  const tabs = page.getByRole("tablist")
  await tabs.getByRole("tab", { name: "Parameters" }).click()
  const gap = page.getByRole("spinbutton", { name: /Gap/ })
  const preview = page.getByRole("img", { name: "Dots preview" })
  assert.equal(await gap.inputValue(), "8")
  const [image, editor] = await page
    .locator(".workspace section")
    .evaluateAll((items) => items.map((node) => node.getBoundingClientRect().toJSON()))
  assert.equal(image.y, editor.y)
  assert.equal(image.height, editor.height)
  assert(image.right <= editor.left)
  const bounds = (await gap.boundingBox())!
  assert(bounds.x >= editor.left && bounds.y + bounds.height <= editor.bottom)
  await gap.fill("11")
  await toggle.click()
  assert.equal(await toggle.getAttribute("aria-expanded"), "false")
  await toggle.click()
  assert.equal(await gap.inputValue(), "11")
  await page.getByRole("tab", { name: "SVGX" }).click()
  const source = tile.getByLabel("SVGX source")
  const code = tile.locator(".mirror code")
  const start = (await code.boundingBox())!.x
  await source.evaluate((input) => (input.scrollLeft = 100))
  await page.waitForFunction(
    (x) => document.querySelector(".mirror code")!.getBoundingClientRect().x === x - 100,
    start,
  )
  await page.keyboard.press("ArrowRight")
  assert.equal(await gap.inputValue(), "11")
  await run(page)
  const previous = await preview.getAttribute("src")
  await gap.fill("-1")
  await run(page)
  assert.match(await page.getByRole("alert").innerText(), /0 to 40/)
  assert.equal(await preview.getAttribute("src"), previous)
  await gap.fill("16")
  await run(page)
  assert.match(await page.getByRole("group", { name: "Dots" }).getByRole("status").innerText(), /gap 16/)
  assert.equal(await download(page), svg("dots", "--set", "gap=16"))
  await page.getByRole("button", { name: "Reset" }).click()
  assert.equal(await gap.inputValue(), "8")
  await gap.fill("12")
  const second = page.getByRole("article", { name: "int", exact: true })
  await second.getByRole("button", { name: "Dots example" }).click()
  await second.getByRole("tab", { name: "Parameters" }).click()
  assert.equal(await second.getByRole("spinbutton", { name: /Gap/ }).inputValue(), "8")
  assert.equal(await tile.getByRole("spinbutton", { name: /Gap/ }).inputValue(), "12")
  await page.close()
})

test("Run edited source in isolation and keep the last valid SVG on failure", async () => {
  const page = await open()
  await page.goto("/examples/dots/")
  const source = page.getByLabel("SVGX source")
  // Let navigation finish moving focus before fill selects the original source.
  await source.click()
  const edited = (await source.inputValue()).replace("int(8,", "int(14,")
  assert.match(edited, /gap: int\(14,/)
  await source.fill(edited)
  assert.equal(await source.inputValue(), edited)
  await source.press("ControlOrMeta+Enter")
  await page.waitForFunction(() => !document.querySelector("fieldset")?.disabled)
  assert.deepEqual(await page.getByRole("alert").allTextContents(), [])
  assert.equal(await page.getByRole("status").innerText(), "Preview updated")
  const expected = svg("dots", "--set", "gap=14")
  assert.equal(await download(page), expected)
  for (const code of [
    "<SVG",
    `postMessage({light:'<svg xmlns="http://www.w3.org/2000/svg"><set attributeName="fill" to="red"/></svg>',dark:'<svg xmlns="http://www.w3.org/2000/svg"/>'})`,
    'postMessage({light:\'<svg xmlns="http://www.w3.org/2000/svg"/>\', dark:\'<svg xmlns="http://www.w3.org/2000/svg" onload="alert()"/>\'})',
    `postMessage({light:'<svg xmlns="http://www.w3.org/2000/svg"><defs>${Array.from({ length: 20 }, (_, i) => `<g id="u${i}"><use href="#u${i + 1}"/><use href="#u${i + 1}"/></g>`).join("")}<g id="u20"><circle r="1"/></g></defs><use href="#u0"/></svg>',dark:'<svg xmlns="http://www.w3.org/2000/svg"/>'})`,
    'postMessage({light:\'<svg xmlns="http://www.w3.org/2000/svg"><defs><g id="x"><use href="#y"/></g><g id="y"><use href="#x"/></g></defs><use href="#x"/></svg>\',dark:\'<svg xmlns="http://www.w3.org/2000/svg"/>\'})',
    "while (true) {}",
  ]) {
    await source.fill(code)
    await run(page)
    assert.match(await page.getByRole("alert").innerText(), /last valid/)
    assert.equal(await download(page), expected)
  }
  await source.fill(
    'postMessage({light:\'<!--note--><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="2"/></svg>\',dark:\'<!--note--><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="2"/></svg>\'})',
  )
  await run(page)
  assert.deepEqual(await page.getByRole("alert").allTextContents(), [])
  assert.match(await download(page), /^<!--note--><svg/)
  await page.getByRole("button", { name: "Reset" }).click()
  await run(page)
  assert.equal(await download(page), svg("dots"))
  await page.close()
})

test("Without JavaScript the source and preview remain available", async () => {
  const page = await open(false)
  await page.emulateMedia({ colorScheme: "dark" })
  await page.goto("/api/#Layer")
  await page.locator("#Layer").getByRole("link", { name: "Copperplate example" }).click()
  assert(await page.getByLabel("SVGX source").isDisabled())
  assert.equal(await page.getByLabel("SVGX source").inputValue(), readFileSync("doc/examples/copperplate.svgx", "utf8"))
  assert(
    await page
      .getByRole("img", { name: "Copperplate preview" })
      .evaluate(
        (image: HTMLImageElement) => image.naturalWidth > 0 && image.currentSrc.endsWith("copperplate.dark.svg"),
      ),
  )
  assert.equal(
    await page.getByRole("link", { name: "Download SVG" }).getAttribute("href"),
    "/examples/copperplate.dark.svg",
  )
  await page.close()
})

test("Tablet galleries stack examples in portrait and pair them in landscape", async () => {
  const page = await open()
  await page.setViewportSize({ width: 834, height: 1194 })
  await page.goto("/examples/")
  const squared = page.getByRole("article", { name: "Squared" })
  const copperplate = page.getByRole("article", { name: "Copperplate" })
  const panel = squared.getByRole("tabpanel")
  const preview = await panel.boundingBox()
  const next = await copperplate.boundingBox()
  assert(preview && next && next.y >= preview.y + preview.height)
  assert(preview.height >= 440 && preview.height <= 480)
  await squared.getByRole("tab", { name: "SVGX" }).click()
  assert.equal((await panel.boundingBox())?.height, preview.height)
  await page.setViewportSize({ width: 1194, height: 834 })
  const left = await squared.boundingBox()
  const right = await copperplate.boundingBox()
  assert(left && right && left.y === right.y && left.x < right.x)
  await page.close()
})

test("Landing page, navigation and example tabs work with the keyboard", async () => {
  const page = await open()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/")
  const logo = page.getByRole("link", { name: "Sumi home" })
  const hero = page.locator(".hero-mark")
  await hero.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)))
  await page.mouse.move(1100, 420)
  await page.waitForFunction(
    () => new DOMMatrixReadOnly(getComputedStyle(document.querySelector(".rosette")!).transform).m41 > 5,
  )
  await logo.click()
  await page.waitForFunction(() =>
    [".home svg", ".hero-mark"].every(
      (selector) => document.querySelector(selector)?.getAnimations()[0]?.playState === "running",
    ),
  )
  await page.keyboard.press("/")
  await page.keyboard.type("Tile.X")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await page.waitForURL("**/api/#Tile.X")
  await page.goto("/#examples")
  const card = page.getByRole("article", { name: "Dots", exact: true })
  await page.route("**/examples/dots.*", (route) => route.abort())
  await card.getByRole("tab", { name: "Preview" }).focus()
  await page.keyboard.press("ArrowRight")
  const source = card.locator("code")
  assert.equal(await source.textContent(), readFileSync("doc/examples/dots.svgx", "utf8"))
  assert((await source.locator(".tok-number").count()) > 0)
  await page.keyboard.press("End")
  assert.equal(await source.textContent(), svg("dots"))
  const copy = card.getByRole("button", { name: "Copy code" })
  await card.locator("pre").hover()
  const panel = (await card.getByRole("tabpanel").boundingBox())!
  const button = (await copy.boundingBox())!
  assert(button.x + button.width > panel.x + panel.width - 16)
  const bottom = panel.y + panel.height - button.y - button.height
  assert(bottom >= 0 && bottom < 16)
  await copy.click()
  await card.getByRole("button", { name: "Copied" }).waitFor()
  await page.setViewportSize({ width: 390, height: 840 })
  const tabs = await card
    .getByRole("tab")
    .evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().toJSON()))
  assert(tabs.every((tab, i) => tab.width >= 48 && (!i || tab.left > tabs[i - 1].right)))
  assert(await card.locator("pre").evaluate((pre) => pre.scrollWidth > pre.clientWidth))
  const height = await card.getByRole("tabpanel").evaluate((element) => element.clientHeight)
  await card.getByRole("tab", { name: "Preview" }).click()
  assert.equal(await card.getByRole("tabpanel").evaluate((element) => element.clientHeight), height)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 2560, height: 1440 })
  const sidebar = page.getByRole("complementary")
  assert.equal(await sidebar.getByRole("link", { name: "Examples" }).getAttribute("href"), "/examples/")
  const summary = sidebar.locator("summary").filter({ hasText: "Start" })
  assert.equal(await sidebar.locator("summary svg").count(), 2)
  await summary.click()
  await summary.click({ clickCount: 3 })
  assert(await sidebar.getByRole("link", { name: "Examples" }).isVisible())
  const heading = page.getByRole("heading", { name: "Examples", exact: true })
  const menu = await sidebar.boundingBox()
  const title = await heading.boundingBox()
  assert(menu && title && Math.abs(menu.y - title.y) < 1)
  await heading.click()
  const table = page.getByRole("table")
  const cards = await page.getByRole("article").evaluateAll((items) => items.map((item) => item.id))
  assert.deepEqual(
    cards.map((name) => name + ".svgx").toSorted(),
    globSync("*.svgx", { cwd: "doc/examples" }).toSorted(),
  )
  const squared = await page.getByRole("article", { name: "Squared" }).boundingBox()
  const copperplate = await page.getByRole("article", { name: "Copperplate" }).boundingBox()
  assert(squared && copperplate && squared.y === copperplate.y && squared.x < copperplate.x)
  assert.deepEqual(
    await table.getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
    cards.map((name) => "#" + name),
  )
  assert((await table.locator("td:last-child").allTextContents()).every((text) => text.trim()))
  await page.locator(".example-index summary").press("Enter")
  assert(await table.isHidden())
  assert.equal(await page.evaluate(() => getSelection()?.toString()), "")
  assert(
    await page.locator(".welcome > p:not(.brand-title)").evaluate((element) => {
      const lines = document.createRange()
      lines.selectNodeContents(element)
      return lines.getClientRects().length === 1
    }),
  )
  for (const width of [320, 390, 768, 1024, 1280, 1440, 1680]) {
    await page.setViewportSize({ width, height: 800 })
    const [intro, gallery] = await page
      .locator(".hero, .gallery")
      .evaluateAll((items) => items.map((element) => element.getBoundingClientRect().width))
    assert.equal(intro, gallery)
    const rosette = (await page.locator(".rosette").boundingBox())!
    assert(Math.abs(rosette.x + rosette.width / 2 - width / 2) < 1)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (width === 1440) {
      assert(
        await page.locator(".features p").evaluateAll((items) =>
          items.every((element) => {
            const lines = document.createRange()
            lines.selectNodeContents(element)
            return lines.getClientRects().length === 1
          }),
        ),
      )
    }
  }
  await page.close()
})

test("Doc resource links emit valid HTML download attributes", () => {
  const html = read("docs/agents/index.html")
  assert.doesNotMatch(html, /download="(?:true|false)"/)
  assert.match(html, /href="\/skills\/sumi\.tar\.gz"\s+download=""/)
})

test("API topics show monospace snippets and full names on one line in equal-width boxes", async () => {
  const page = await open()
  await page.goto("/api/")
  const fonts = await page
    .locator(".topics pre code")
    .evaluateAll((items) => items.map((el) => getComputedStyle(el).fontFamily))
  assert.ok(fonts.length >= 9)
  for (const family of fonts) assert.match(family, /monospace/i, family)
  const links = page.locator(".topics .links")
  for (const [width, columns] of [
    [1440, 5],
    [1050, 4],
    [360, 1],
  ] as const) {
    await page.setViewportSize({ width, height: 900 })
    const boxes = await links.locator("a").evaluateAll((anchors) =>
      anchors.map((a) => {
        const box = a.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(a.querySelector("code") ?? a)
        return {
          text: a.textContent,
          href: a.getAttribute("href"),
          top: box.top,
          width: box.width,
          lines: range.getClientRects().length,
          fits: range.getBoundingClientRect().right <= box.right - parseFloat(getComputedStyle(a).paddingInlineEnd),
        }
      }),
    )
    const [first] = boxes
    assert.ok(first)
    assert.equal(boxes.filter((box) => box.top === first.top).length, columns)
    for (const box of boxes) {
      assert.equal(box.href, "#" + box.text)
      assert.equal(box.lines, 1, box.text + " wrapped at " + width)
      assert.ok(box.fits, box.text + " overflowed at " + width)
      assert.ok(Math.abs(box.width - first.width) < 1, box.text + " changed width at " + width)
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await links.getByRole("link", { name: "scene.aligned", exact: true }).click()
  await page.waitForURL("**/api/#scene.aligned")
  await page.close()
})

test("Favicon adapts the single S mark without modifying logo.svg", async () => {
  assert.match(read("index.html"), /<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg" \/>/)
  const icon = read("favicon.svg")
  const logo = read("examples/logo.svg")
  const curve = /<path\s+id="curve"\s+d="([^"]+)"/.exec(logo)?.[1]
  assert(curve)
  assert.ok(icon.includes(`<path id="curve" d="${curve}" />`))
  assert.ok(icon.includes("light-dark("))
  assert.ok(icon.includes("@media (width &lt;= 32px)"))
  assert.ok(icon.includes('id="shadow"') && icon.includes('id="mark"'))
  assert.ok(!icon.includes("rotate("))
  assert.match(logo, /stroke-width="1\.5"/)
  const page = await open()
  await page.goto("/")
  const size = await page.evaluate(async () => {
    const img = new Image()
    img.src = "/favicon.svg"
    await img.decode()
    return { w: img.naturalWidth, h: img.naturalHeight }
  })
  assert.deepEqual(size, { w: 32, h: 32 })
  await page.close()
})

test("form helpers classify controls, validate values, and isolate param/style keys", () => {
  const sheetField: FieldMeta = {
    name: "sheet",
    kind: "paper",
    default: { name: "a4", width: 210, height: 297, unit: "mm" },
    choices: [{ name: "a4", width: 210, height: 297, unit: "mm" }, "a5"],
  }
  const params: FieldMeta[] = [
    { name: "flag", kind: "bool", default: false },
    { name: "mode", kind: "choice", default: "a", choices: ["a", "b"] },
    { name: "enumPick", kind: "enum", default: "x", choices: ["x", "y"] },
    { name: "tags", kind: "choices", default: ["p"], choices: ["p", "q"] },
    sheetField,
    { name: "freeSheet", kind: "paper", default: "a4" },
    { name: "step", kind: "num", default: 2, choices: [2, 4, 8] },
    { name: "count", kind: "int", default: 3, range: [1, 5] },
    { name: "gap", kind: "mm", default: 2.5, range: [0, 10] },
    { name: "label", kind: "text", default: "hi", range: [1, 4] },
    { name: "ink", kind: "color", default: "#112233" },
    { name: "namedInk", kind: "color", default: "navy" },
    { name: "emptyList", kind: "numbers", default: [] },
    { name: "origin", kind: "point", default: [0, 0] },
    { name: "pad", kind: "margin", default: [1, 2] },
  ]
  const styleFields: StyleFieldMeta[] = [{ name: "ink", kind: "color", light: "#000000", dark: "#ffffff" }]

  assert.deepEqual(
    params.map((field) => fieldInputKind(field)),
    [
      "checkbox",
      "select",
      "select",
      "choices",
      "select",
      "text",
      "select",
      "number",
      "number",
      "text",
      "color",
      "text",
      "compound",
      "compound",
      "compound",
    ],
  )
  assert.equal(choiceValues(sheetField)[0]?.label, "a4 (210×297 mm)")
  assert.equal(choiceValues(sheetField)[1]?.label, "a5")

  const fd = new FormData()
  fd.set(fieldKey("param", "flag"), "on")
  fd.set(fieldKey("param", "mode"), "b")
  fd.set(fieldKey("param", "enumPick"), "y")
  fd.append(fieldKey("param", "tags"), "p")
  fd.append(fieldKey("param", "tags"), "q")
  fd.set(fieldKey("param", "sheet"), JSON.stringify({ name: "a4", width: 210, height: 297, unit: "mm" }))
  fd.set(fieldKey("param", "freeSheet"), '{"name":"custom","width":100,"height":120,"unit":"mm"}')
  fd.set(fieldKey("param", "step"), "4")
  fd.set(fieldKey("param", "count"), "5")
  fd.set(fieldKey("param", "gap"), "3.5")
  fd.set(fieldKey("param", "label"), "ok")
  fd.set(fieldKey("param", "ink"), "#abcdef")
  fd.set(fieldKey("param", "namedInk"), "rebeccapurple")
  fd.set(fieldKey("param", "emptyList"), "")
  fd.set(fieldKey("param", "origin"), "1, 2")
  fd.set(fieldKey("param", "pad"), "4, 5")

  const ok = parseForm(params, styleFields, fd, { ink: "#00ff00" })
  assert.equal(ok.ok, true)
  assert.equal(ok.params.ink, "#abcdef")
  assert.equal(ok.style.ink, "#00ff00")
  assert.deepEqual(ok.params.freeSheet, { name: "custom", width: 100, height: 120, unit: "mm" })
  assert.deepEqual(ok.params.emptyList, [])
  assert.deepEqual(ok.params.origin, [1, 2])
  assert.deepEqual(ok.params.pad, [4, 5])
  assert.equal(ok.params.step, 4)

  const badCount = new FormData()
  for (const [k, v] of fd.entries()) badCount.append(k, v)
  badCount.set(fieldKey("param", "count"), "6")
  assert.equal(parseForm(params, styleFields, badCount, {}).ok, false)

  const badLabel = new FormData()
  for (const [k, v] of fd.entries()) badLabel.append(k, v)
  badLabel.set(fieldKey("param", "label"), "toolong")
  assert.equal(parseForm(params, styleFields, badLabel, {}).ok, false)

  const badPaper = new FormData()
  for (const [k, v] of fd.entries()) badPaper.append(k, v)
  badPaper.set(fieldKey("param", "freeSheet"), "{broken")
  assert.equal(parseForm(params, styleFields, badPaper, {}).ok, false)
})

test("Alef UI layout gates hold for hero buttons, disclosures, targets, and input modality", async () => {
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
    [320, 800],
  ] as const) {
    const page = await browser.newPage({
      baseURL: "https://site.test",
      viewport: { width, height },
    })
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url())
      assert.equal(url.origin, "https://site.test")
      const path = join(".local/var/js/site/build", url.pathname, url.pathname.endsWith("/") ? "index.html" : "")
      return route.fulfill({ path })
    })
    page.setDefaultTimeout(8000)
    await page.goto("/")
    assert.equal(await page.title(), "Sumi")
    const metrics = await page.evaluate(() => {
      const probe = document.createElement("span")
      probe.style.fontSize = "var(--body)"
      document.body.appendChild(probe)
      const bodyFontSize = getComputedStyle(probe).fontSize
      probe.remove()
      const buttons = Array.from(document.querySelectorAll(".intro .buttons .button")).map((el) => {
        const rect = el.getBoundingClientRect()
        const cs = getComputedStyle(el)
        const range = document.createRange()
        range.selectNodeContents(el)
        return {
          text: el.textContent?.trim(),
          w: rect.width,
          h: rect.height,
          lines: range.getClientRects().length,
          fontFamily: cs.fontFamily,
          fontSize: cs.fontSize,
          fontWeight: cs.fontWeight,
        }
      })
      return {
        bodyFontSize,
        buttons,
        overflow: document.documentElement.scrollWidth > innerWidth,
        disclosureIcon: document.querySelectorAll(".example-index > summary svg").length,
      }
    })
    const [primary, secondary] = metrics.buttons
    assert.ok(primary && secondary, `${width}x${height}`)
    for (const btn of [primary, secondary]) {
      assert.match(btn.fontFamily, /Public Sans/)
      assert.equal(btn.fontSize, metrics.bodyFontSize, `${width}x${height} ${btn.text}`)
      assert.equal(btn.fontWeight, "600", `${width}x${height} ${btn.text}`)
    }
    assert.ok(Math.abs(primary.w - secondary.w) < 1, `${width}x${height}: ${primary.w} vs ${secondary.w}`)
    assert.ok(Math.abs(primary.h - secondary.h) < 1, `${width}x${height}: ${primary.h} vs ${secondary.h}`)
    assert.ok(primary.h >= 44, `${width}x${height}: height ${primary.h}`)
    assert.equal(primary.lines, 1)
    assert.equal(secondary.lines, 1)
    assert.equal(metrics.overflow, false, `${width}x${height} overflow`)
    assert.equal(metrics.disclosureIcon, 1)
    if (width === 1440) {
      await page.goto("/api/")
      await page.locator("article button.icon").first().waitFor()
      await page.mouse.click(20, 20)
      assert.equal(await page.evaluate(() => document.documentElement.dataset.keyboard), "false")
      await page.keyboard.press("Tab")
      assert.equal(await page.evaluate(() => document.documentElement.dataset.keyboard), "true")
      assert.equal(await page.locator("details > summary svg").count(), 1)
      const letters = await page.locator(".letters a").evaluateAll((anchors) =>
        anchors.map((a) => {
          const rect = a.getBoundingClientRect()
          return { text: a.textContent?.trim(), w: rect.width, h: rect.height }
        }),
      )
      assert.ok(letters.length > 0)
      for (const letter of letters) {
        assert.ok(letter.w >= 43.5 && letter.h >= 43.5, `${letter.text}: ${letter.w}x${letter.h}`)
      }
    }
    await page.close()
  }
})
