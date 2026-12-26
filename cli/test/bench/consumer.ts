import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import {
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"
import { createRequire } from "node:module"
import { decompile, parse, extract } from "@elifba/sumi/derender"
import { exportSVG } from "@elifba/sumi/core"
import { decodeScene, decodeVariant } from "@elifba/sumi/wire"
import { roundtrip, sample, unsafe } from "../../../lib/test/consumer/imports.ts"
import pkg from "#manifest" with { type: "json" }
import { repository } from "../harness.ts"
import { session } from "./mcp.ts"
import { packets } from "../../../lib/test/packets.ts"

test("The packed consumer renders the same SVG across hosts and isolates browser mounts", async (t) => {
  mkdirSync(".local/tmp", { recursive: true })
  const cwd = mkdtempSync(resolve(".local/var/js/consumer."))
  const scratch = mkdtempSync(resolve(".local/tmp/compile."))
  // The standalone process must not see the project's package or node_modules.
  const isolated = mkdtempSync(join(tmpdir(), "sumi."))
  t.after(() => {
    for (const dir of [cwd, isolated, scratch]) rmSync(dir, { recursive: true, force: true })
  })
  const fixtures = "lib/test/consumer"
  for (const dir of [cwd, isolated]) cpSync(fixtures, dir, { recursive: true })
  writeFileSync(join(isolated, "sample.svg"), sample)
  const source = decompile(sample)
  const target = decompile(sample, { target: "#ZIGZ" })
  for (const dir of [cwd, isolated]) {
    writeFileSync(join(dir, "imported.tsx"), source)
    writeFileSync(join(dir, "target.tsx"), target)
  }
  execFileSync(resolve(".local/var/js/node_modules/oxfmt/bin/oxfmt"), [
    "--no-ignore",
    "--check",
    join(cwd, "imported.tsx"),
    join(cwd, "target.tsx"),
  ])
  const expected = readFileSync(join(cwd, "pacman.svg"), "utf8")
  const archive = resolve(`.local/var/js/pkg/elifba-sumi-${pkg.version}.tgz`)
  writeFileSync(join(cwd, "package.json"), '{"type":"module","private":true}')
  execFileSync(
    "npm",
    [
      "install",
      "--no-bin-links",
      "--prefer-offline",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      archive,
      "typescript@6.0.3",
    ],
    { cwd },
  )
  const local = join(cwd, "node_modules")
  // Copy only core so both compilers and the runtime must resolve it without the other subpaths.
  const core = join(cwd, "standalone/core")
  cpSync(join(local, "@elifba/sumi/lib/core"), core, { recursive: true })
  const isolatedCore = await import(pathToFileURL(join(core, "index.js")).href)
  assert.equal(isolatedCore.element("g", {}).tag, "g")
  const geometry = (runtime: string) =>
    execFileSync(
      runtime,
      [
        "--input-type=module",
        "-e",
        'import { measurements } from "./geometry.ts"; console.log(JSON.stringify(measurements))',
      ],
      { cwd, encoding: "utf8" },
    )
  const measurements = geometry(process.execPath)
  assert.ok(measurements.trim())
  assert.equal(measurements, geometry("bun"))
  const cli = join(local, "@elifba/sumi/cli/index.js")
  const packed = readFileSync(join(cwd, "node_modules/@elifba/sumi/package.json"), "utf8")
  assert.doesNotMatch(packed, /\.local\//)

  const svgx = join(local, "@elifba/sumi/cli/svgx/index.js")
  const standalone = join(isolated, "sumi")
  const compiled = join(isolated, "svgx")
  function runner(binary: string) {
    return binary === cli ? svgx : compiled
  }
  function check(binary: string, ...args: string[]): string {
    if (args[0] === "svgx") return execFileSync(runner(binary), args.slice(1), { cwd: isolated, encoding: "utf8" })
    return execFileSync(binary, args, { cwd: isolated, encoding: "utf8" })
  }
  cpSync(join(local, "@elifba/sumi/skills/sumi"), isolated, { recursive: true })
  await t.test("Packaged editor adapters resolve bundled tools.js", () => {
    for (const file of [
      "etc/editors/neovim/init.lua",
      "etc/editors/vscode/package.json",
      "etc/editors/vscode/extension.cjs",
    ])
      assert.ok(existsSync(join(local, "@elifba/sumi", file)), file)
    for (const editor of ["neovim", "vscode"])
      assert.ok(
        existsSync(resolve(local, "@elifba/sumi/etc/editors", editor, "..", "..", "..", "cli", "svgx", "tools.js")),
      )
  })
  await t.test("Skill examples run against the packaged CLI", () =>
    checkSkill(isolated, (...args) => check(cli, ...args)),
  )
  mkdirSync(join(cwd, "host"))
  writeFileSync(join(cwd, "host/marks.tsx"), "export const Mark = () => <circle r={2} />")
  writeFileSync(
    join(cwd, "host/sheet.tsx"),
    'import { Mark } from "./marks.js"\nexport const sheet = () => <SVG size={10}><Mark /></SVG>',
  )
  const registered = execFileSync(
    process.execPath,
    [
      "--import",
      "@elifba/sumi/register",
      "--input-type=module",
      "-e",
      'import { sheet } from "./host/sheet.tsx"\nimport { exportSVG } from "@elifba/sumi"\nconsole.log(exportSVG(sheet()))',
    ],
    { cwd, encoding: "utf8" },
  )
  assert.match(registered, /<circle r="2"/)
  const guide = check(cli, "render", "copperplate.tsx")
  const report = check(cli, "inspect", "copperplate.tsx", "inventory")
  const inventory = JSON.parse(report).result
  assert.equal(inventory.laser.duplicateSegments, 7)
  const copperplate = readFileSync(join(cwd, "copperplate.svg"), "utf8")
  const { svg: guideSVG, provenance } = JSON.parse(guide)
  const guideHashes = { geometryHash: provenance.geometryHash, styleHash: provenance.styleHash }
  assert.equal(guideSVG, copperplate)
  const baseline = check(cli, "render", "pacman.tsx")
  const reference = JSON.parse(check(cli, "inspect", "pacman.tsx", "snapshot"))
  const nodes = decodeScene(reference.snapshot).nodes
  const lines = readFileSync(join(cwd, "dots.tsx"), "utf8").split("\n")
  const line = 1 + lines.findIndex((text) => text.includes('id="dot-2"'))
  assert.equal(nodes.find((n) => n.stableKey === "#dot-2")?.source?.line, line)
  const result = JSON.parse(baseline)
  const savedVariant = decodeVariant({
    schemaVersion: "sumi.variant/1",
    drawing: "pacman.tsx",
    precision: 4,
    params: {},
    profile: null,
    style: {},
    rules: {},
    provenance: result.provenance,
  })
  writeFileSync(join(isolated, "pacman.json"), JSON.stringify(savedVariant))
  const query = "distance(#dot-1,#dot-2)"
  const measured = JSON.parse(check(cli, "inspect", "pacman.tsx", query)).result
  assert.equal(measured.length, 1)
  assert.ok(Math.abs(measured[0].distance - (6 * 25.4) / 96) < 1e-12)
  assert.equal(result.svg, expected)
  assert.equal(result.complete, true)
  const spread = check(cli, "svgx", "spread.tsx")
  assert.match(spread, /<use id="copy" xlink:href="#dot"\/>/)
  assert.match(spread, /inkscape:label="Shapes"/)
  assert.match(spread, /xmlns:xlink="http:\/\/www.w3.org\/1999\/xlink"/)

  const compilers = [join(local, "typescript/bin/tsc"), resolve(".local/var/js/node_modules/typescript/bin/tsc")]
  const preview = { revision: "r1", status: "ok", params: { paper: "a6", landscape: false, position: "right" } }
  writeFileSync(
    join(cwd, "scope.ts"),
    'import "@elifba/sumi";\nimport type {} from "@elifba/sumi/register";\nimport "./standalone/core/index.js";\n// @ts-expect-error The Prelude requires opt-in.\nvoid Canvas;',
  )
  for (const jsx of ["react-jsx", "react-jsxdev"])
    await t.test("Packed types and rendering with " + jsx, async () => {
      writeFileSync(
        join(cwd, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            strict: true,
            exactOptionalPropertyTypes: true,
            noUncheckedIndexedAccess: true,
            module: "NodeNext",
            target: "ES2024",
            lib: ["ES2024"],
            types: [],
            jsx,
            jsxImportSource: "@elifba/sumi",
            outDir: jsx,
          },
          include: ["*.tsx", "*.ts"],
        }),
      )
      for (const tsc of compilers) {
        execFileSync(tsc, ["-p", "tsconfig.json"], { cwd, stdio: "inherit" })
      }
      const consumer = await import(pathToFileURL(join(cwd, jsx, "index.js")).href)
      for (const packet of packets.slice(0, 3)) assert.deepEqual(consumer.decodeFeedback(packet), packet)
      for (const packet of packets.slice(3, 5)) assert.deepEqual(consumer.decodeOverlay(packet), packet)
      assert.deepEqual(consumer.decodeAttention(packets[5]), packets[5])
      assert.equal(consumer.svg, expected)
      assert.deepEqual(consumer.preview, preview)
      assert.deepEqual(consumer.gaps, measured)
      assert.equal(consumer.copperplate, copperplate)
      if (spawnSync("rsvg-convert", ["--version"]).status === 0) {
        const png = Buffer.from(await consumer.thumbnail())
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [72, 48])
      }
      assert.deepEqual(consumer.inventory, inventory)
      assert.equal(consumer.snapshot.schemaVersion, "sumi.scene/1")
      assert.equal(consumer.snapshot.nodes.length, 74)
      assert.equal(consumer.changes.verdict, "style-only")
      assert.equal(consumer.changes.styleOnlyChanged[0].stableKey, "#frame")
      assert.deepEqual(await consumer.guideHashes, guideHashes)
      const { geometryHash, styleHash } = result.provenance
      assert.deepEqual(await consumer.digests, { geometryHash, styleHash })
      if (jsx === "react-jsxdev") {
        assert.equal(consumer.location.line, line)
        assert.equal(consumer.location.file, join(cwd, "dots.tsx"))
      } else assert.equal(consumer.location, undefined)
    })

  for (const [entry, output] of [
    [cli, standalone],
    [svgx, compiled],
  ] as const)
    execFileSync(
      "bun",
      [
        "build",
        "--compile",
        "--no-compile-autoload-dotenv",
        "--no-compile-autoload-bunfig",
        "--external",
        "oxc-transform",
        "--outfile",
        output,
        entry,
      ],
      { cwd: scratch },
    )
  const bad = readFileSync(join(isolated, "spread.tsx"), "utf8").replace("r={3}", 'stroke-wdith="2"')
  writeFileSync(join(isolated, "bad.tsx"), bad)
  writeFileSync(join(isolated, "settings.json"), JSON.stringify({ height: 9 }))
  writeFileSync(join(isolated, "data.svg"), "export default 1;")
  writeFileSync(
    join(isolated, "import.tsx"),
    'import value from "./data.svg"; import settings from "./settings.json" with { type: "json" }; import {SVG, Canvas} from "@elifba/sumi"; export default <SVG canvas={Canvas({width:value.length,height:settings.height})} />;',
  )
  const labelArgs = ["render", "label.tsx", "--set=paper=a4", "--set=landscape=true", "--set=position=right"]
  const labelReport = check(cli, ...labelArgs)
  const matrix = check(cli, "inspect", "parallel.tsx", "matrix")
  const { cells, rules, axes } = JSON.parse(matrix).result
  assert.equal(cells.length, 22)
  assert.deepEqual(
    rules[0].targets,
    cells.slice(0, 12).map((cell: { variantId: string }) => cell.variantId),
  )
  assert.deepEqual(axes.nib.candidates, [2])
  const cellId = cells[0].variantId
  const cellArgs = ["render", "parallel.tsx", "--variant", cellId]
  const cellReport = check(cli, ...cellArgs)
  const batch = check(cli, "render", "parallel.tsx", "--matrix")
  const sequence = check(cli, "diff", "parallel.tsx", "--sequence")
  const repair = check(cli, "verify", "pair.tsx", "--matrix", "--fix")
  assert.equal(JSON.parse(repair).patched, true)
  writeFileSync(
    join(isolated, "press.ts"),
    'import "./dots.js"; import {builtin} from "@elifba/sumi/audit"; export default builtin.laser;',
  )
  const verifyArgs = ["verify", "pair.tsx", "--matrix", "--set=width=9", "--policy=press.ts"]
  writeFileSync(
    join(isolated, "empty.ts"),
    'import "./dots.js"; import {policy} from "@elifba/sumi/audit"; export default policy([]);',
  )
  const verified = check(cli, ...verifyArgs)
  assert.equal(JSON.parse(verified).setFindings[0].status, "pass")
  const cell = decodeVariant({
    schemaVersion: "sumi.variant/1",
    matrix: "parallel.tsx",
    variantId: cellId,
    params: { nib: 3, paper: "a4", slantStep: 3 * 2.2, slant: 80 },
    profile: "outlined",
    style: {},
    rules: {},
    precision: 4,
    provenance: JSON.parse(cellReport).provenance,
  })
  writeFileSync(join(isolated, "cell.json"), JSON.stringify(cell))
  writeFileSync(
    join(isolated, "pen.tsx"),
    readFileSync(join(isolated, "parallel.tsx"), "utf8").replace(/^import .*\n/, ""),
  )
  assert.match(JSON.parse(labelReport).svg, /cx="292"/)
  const implicit = readFileSync(join(isolated, "label.tsx"), "utf8").replace(/^import .*\n/, "")
  writeFileSync(join(isolated, "implicit.tsx"), implicit)
  const labelNodes = JSON.parse(check(cli, "inspect", "implicit.tsx", "snapshot")).snapshot.nodes
  assert.equal(labelNodes.at(-1).source.line, 1 + implicit.split("\n").findIndex((text) => text.includes('id="mark"')))
  writeFileSync(join(isolated, "label"), "#!/usr/bin/env svgx\n" + implicit)
  linkSync(join(isolated, "label"), join(isolated, "alias.svg"))
  writeFileSync(join(isolated, "size.ts"), "export const sheet: Canvas = Canvas(Paper.a6);")
  mkdirSync(join(isolated, "v1.2"))
  writeFileSync(
    join(isolated, "v1.2", "card"),
    `#!/usr/bin/env svgx
    import {sheet} from "../size.js";
    export default <SVG canvas={sheet}><circle r={1}/></SVG>;`,
  )
  writeFileSync(
    join(isolated, "scope.tsx"),
    `
    import { sheet } from "./size.js";
    import { SVG } from "@elifba/sumi/component";
    const Layer = () => <g id="local" />;
    function dot(Grid: number) { return <circle cx={Grid} r={1}/>; }
    if ("Canvas" in globalThis) throw Error("Leaked binding.");
    const drawing = <SVG canvas={sheet}><Layer />{dot(Grid(sheet.inner, 2, 5).rows)}</SVG>;
    const scene: Scene = Scene(drawing);
    const origin: G.Point = G.apply(scene.canvas.localToMm, { x: M.cos(90), y: M.sin(180) });
    if (origin.x !== 0 || origin.y !== 0) throw Error("Invalid canvas transform.");
    export default drawing;
  `,
  )
  const scope = check(cli, "svgx", "scope.tsx")
  const repo = join(isolated, "repo")
  const { commit } = repository(repo, "sha256")
  cpSync(join(isolated, "scope.tsx"), join(repo, "scope.tsx"))
  cpSync(join(isolated, "size.ts"), join(repo, "size.ts"))
  commit()
  writeFileSync(join(repo, "size.ts"), "export const sheet: Canvas = Canvas(Paper.a4);")
  const historical = check(cli, "diff", "repo/scope.tsx", "--baseline=git:HEAD")
  assert.equal(JSON.parse(historical).diff.sizeDiff, true)
  assert.match(scope, /<g id="local"\/>/)
  assert.match(scope, /<circle cx="14"/)
  writeFileSync(
    join(isolated, "dots.svgx"),
    'export const doc = "Dots"\nexport function Dot() { return <circle r={3} doc="Fixed radius" /> }',
  )
  writeFileSync(
    join(isolated, "row.svgx"),
    'import { Dot } from "dots"\nimport { cos } from "@elifba/sumi/math"\nconst span = M.round(28 * cos(60), 2)\n<SVG size={20} id="row" doc="Row"><Repeat.X span={span} size="auto" gap={2}><Dot /></Repeat.X></SVG>',
  )
  writeFileSync(join(isolated, "dynamic.svgx"), 'const { Dot } = await import("dots"); <SVG size={20}><Dot /></SVG>')
  let face: Buffer | undefined
  for (const binary of [cli, standalone]) {
    const host = binary === cli ? "Node" : "Bun"
    await t.test(host + " dynamic imports retain original source columns", () => {
      const row = JSON.parse(check(binary, "inspect", "dynamic.svgx", "nodes")).result
      assert.equal(row[0].source.column, readFileSync(join(isolated, "dynamic.svgx"), "utf8").indexOf("<SVG") + 1)
      assert.equal(row[1].source.line, 2)
    })
    const rowSVG = check(binary, "svgx", "row.svgx")
    assert.doesNotMatch(rowSVG, /doc=|Fixed radius/)
    assert.equal(JSON.parse(check(binary, "inspect", "dots.svgx", "preamble")).result.text, "Dots")
    const docs = JSON.parse(check(binary, "inspect", "row.svgx", "doc")).result
    assert.equal(docs.modules[0].text, "Dots")
    assert.deepEqual(
      docs.entries.map((entry: { text: string }) => entry.text),
      ["Row", "Fixed radius", "Fixed radius"],
    )
    assert.equal(rowSVG.match(/<circle r="3"/g)?.length, 2)
    assert.equal(JSON.parse(check(binary, "render", "row.svgx")).svg, rowSVG)
    const samples = Array.from({ length: 10 }, () => {
      const start = performance.now()
      const svg = check(binary, "svgx", "pacman.tsx")
      const elapsed = performance.now() - start
      assert.equal(svg, expected)
      return elapsed
    }).toSorted((a, b) => a - b)
    const median = ((samples[4] ?? 0) + (samples[5] ?? 0)) / 2
    t.diagnostic((binary === cli ? "Node" : "Bun") + " cold svgx median over 10 processes " + median.toFixed(2) + " ms")
    await t.test(host + " MCP sessions", () => session(binary, isolated))
    const png = spawnSync(binary, ["render", "pacman.tsx", "--output=face.png", "--overwrite"], {
      cwd: isolated,
      encoding: "utf8",
    })
    if (png.status === 0) {
      const bytes = readFileSync(join(isolated, "face.png"))
      assert.equal(JSON.parse(png.stdout).bytes, bytes.length)
      if (face) assert.deepEqual(bytes, face)
      face = bytes
    } else {
      assert.equal(png.status, 6, png.stderr)
      assert.equal(JSON.parse(png.stdout).diagnostics[0].code, "backend-unavailable")
      assert.ok(spawnSync("rsvg-convert", ["--version"]).error)
    }
    assert.equal(check(binary, "diff", "repo/scope.tsx", "--baseline=git:HEAD"), historical)
    assert.equal(check(binary, "svgx", "scope.tsx"), scope)
    assert.equal(check(binary, "inspect", "pen.tsx", "matrix"), matrix)
    assert.equal(check(binary, ...cellArgs), cellReport)
    assert.equal(check(binary, "render", "parallel.tsx", "--matrix"), batch)
    assert.equal(check(binary, "diff", "parallel.tsx", "--sequence"), sequence)
    assert.equal(check(binary, "verify", "pair.tsx", "--matrix", "--fix"), repair)
    assert.equal(JSON.parse(check(binary, "diff", "cell.json", "cell.json")).diff.mode, "variant")
    const guarded = check(binary, "verify", "cell.json", "--baseline=parallel.tsx", "--lock=#band", "--lock", cellId)
    assert.deepEqual(JSON.parse(guarded).lockViolations, [])
    assert.equal(JSON.parse(check(binary, "diff", "cell.json", "--baseline=parallel.tsx")).diff.verdict, "identical")
    assert.equal(JSON.parse(check(binary, "diff", "pacman.json", "pacman.tsx")).diff.verdict, "identical")
    assert.equal(check(binary, ...verifyArgs), verified)
    assert.deepEqual(
      JSON.parse(check(binary, "verify", "pacman.tsx", "--policy=empty.ts")).provenance,
      result.provenance,
    )
    assert.equal(check(binary, "render", "cell.json"), cellReport)
    assert.deepEqual(JSON.parse(check(binary, "verify", "cell.json")).provenance, cell.provenance)
    assert.equal(check(binary, "svgx", "implicit.tsx", ...labelArgs.slice(2)), JSON.parse(labelReport).svg)
    rmSync(join(isolated, "label.svg"), { force: true })
    assert.equal(check(binary, "svgx", "label", "--save"), "")
    writeFileSync(
      join(isolated, "dot"),
      '#!/usr/bin/env svgx\nSVG({size:10,params:{r:mm(2)},style:{ink:color("red")}},({r},{ink})=><circle r={r} fill={ink}/>)',
    )
    assert.match(check(binary, "svgx", "dot", "--style", "ink=navy"), /fill="#000080"/)
    const card = JSON.parse(check(binary, "render", "v1.2/card"))
    assert.equal(card.provenance.drawing, "v1.2/card")
    assert.match(card.svg, /<circle r="1"/)
    for (const flags of [
      ["--save"],
      ["--output", "alias.svg", "--overwrite"],
      ["--output", "label.tsx", "--overwrite"],
    ]) {
      const conflict = spawnSync(runner(binary), ["label", ...flags], { cwd: isolated, encoding: "utf8" })
      assert.equal(conflict.status, 6)
      assert.equal(conflict.stdout, "")
    }
    assert.equal(readFileSync(join(isolated, "label.svg"), "utf8"), check(binary, "svgx", "label.tsx"))
    assert.equal(check(binary, ...labelArgs), labelReport)
    const contracts = JSON.parse(check(binary, "--version")).contracts
    for (const version of [
      "sumi.scene/1",
      "sumi.baseline/1",
      "sumi.variant/1",
      "sumi.checks/1",
      "sumi.diff/1",
      "sumi.feedback/1",
      "sumi.overlay/1",
      "sumi.attention/1",
    ])
      assert.ok(contracts.includes(version))
    assert.equal(check(binary, "render", "--variant", "pacman.json"), baseline)
    const inline = check(binary, "inspect", "pacman.tsx", "snapshot")
    assert.equal(check(binary, "inspect", "pacman.tsx", "snapshot"), inline)
    const current = JSON.parse(inline)
    const snapshot = decodeScene(current.snapshot)
    assert.deepEqual(current, reference)
    const installed = check(binary, "inspect", "pacman.tsx", "snapshot", "--output", "saved.json", "--overwrite")
    const saved = readFileSync(join(isolated, "saved.json"), "utf8")
    assert.equal(JSON.parse(installed).bytes, Buffer.byteLength(saved))
    assert.deepEqual(JSON.parse(saved), {
      schemaVersion: "sumi.baseline/1",
      snapshot,
      provenance: current.provenance,
    })
    assert.equal(check(binary, "inspect", "copperplate.tsx", "inventory"), report)
    assert.deepEqual(JSON.parse(check(binary, "inspect", "pacman.tsx", query)).result, measured)
    assert.equal(JSON.parse(check(binary, "derender", "sample.svg")).tsx, source)
    assert.equal(JSON.parse(check(binary, "derender", "sample.svg", "--target", "#ZIGZ")).tsx, target)
    const stdin = execFileSync(binary, ["derender", "-"], { cwd: isolated, encoding: "utf8", input: sample })
    assert.equal(JSON.parse(stdin).tsx, source)
    assert.equal(check(binary, "svgx", "imported.tsx"), roundtrip(sample))
    assert.equal(check(binary, "svgx", "target.tsx"), exportSVG(extract(parse(sample), "#ZIGZ")))
    assert.equal(check(binary, "render", "pacman.tsx"), baseline)
    assert.equal(check(binary, "render", "copperplate.tsx"), guide)
    assert.equal(check(binary, "svgx", "copperplate.tsx"), copperplate)
    for (const angle of [55, 60, 58])
      for (const row of [1, 2]) {
        const output = check(
          binary,
          "inspect",
          "copperplate.tsx",
          `pitch(#slant-row-${row})`,
          "--set",
          `slant=${angle}`,
        )
        const { result: gaps } = JSON.parse(output)
        assert.equal(gaps.length, 14)
        for (const gap of gaps) assert.ok(Math.abs(gap - 6) < 0.01)
      }
    assert.equal(check(binary, "svgx", "pacman.tsx"), expected)
    assert.equal(check(binary, "svgx", "spread.tsx"), spread)
    const invalid = spawnSync(binary, ["render", "bad.tsx"], { cwd: isolated, encoding: "utf8" })
    assert.equal(invalid.status, 2)
    assert.match(invalid.stderr, /stroke-wdith/)
    const data = check(binary, "render", "import.tsx")
    assert.match(JSON.parse(data).svg, /width="17mm" height="9mm"/)
  }

  cpSync("lib/test/browser/mount.ts", join(cwd, "mount.ts"))
  writeFileSync(join(cwd, "browser.ts"), 'export * from "./index.js"; export * from "./mount.js";')
  for (const tsc of compilers) {
    execFileSync(tsc, ["-p", "tsconfig.json", "--noEmit", "--lib", "ES2024,DOM"], { cwd, stdio: "inherit" })
  }
  await t.test("Browser consumers see only the static Derender exports", () => {
    writeFileSync(
      join(cwd, "browser.ts"),
      'import * as d from "@elifba/sumi/derender";\n// @ts-expect-error Only the Node entry provides preserve.\nvoid d.preserve;',
    )
    for (const tsc of compilers)
      execFileSync(tsc, ["-p", "tsconfig.json", "--noEmit", "--customConditions", "browser", "--lib", "ES2024,DOM"], {
        cwd,
        stdio: "inherit",
      })
  })
  writeFileSync(join(cwd, "browser.ts"), 'export * from "./index.js"; export * from "./mount.js";')
  execFileSync("bun", ["build", "browser.ts", "--target=browser", "--format=esm", "--outfile=browser.js"], { cwd })
  rmSync(join(cwd, "scope.ts"))
  writeFileSync(join(cwd, "implicit.tsx"), implicit)
  writeFileSync(
    join(cwd, "checks.tsx"),
    `
    import label from "./implicit.js";
    declare module "@elifba/sumi/core" {
      interface DialectAttributes { "sample:note"?: string }
      interface DialectElements { "sample:part": { label: string } }
    }
    <g sample:note="tag"><sample:part label="test" /></g>;
    // @ts-expect-error Dialect attributes keep the declared type.
    <g sample:note={1} />;
    const sheet: Canvas = Canvas(Paper.a6);
    const grid: Grid = Grid(sheet.inner, 2, 5);
    const origin: G.Point = G.snap({ x: M.sin(0), y: 0 }, 1)
    const corner = G.apply(G.fit(grid.box, sheet.inner), origin)
    const diagonal: Path = G.path(origin).line(corner)
    const sheetWithGuides = <SVG canvas={sheet}>
      <Path d={diagonal} />
      <Hatch box={grid.box} angle={55} step={6} />
    </SVG>
    const scene: Scene = Scene(sheetWithGuides)
    // @ts-expect-error Missing height.
    Canvas({width: 10});
    // @ts-expect-error The canvas prop requires a Canvas.
    <SVG canvas={12} />;
    // @ts-expect-error The label retains the inferred literal choices.
    label({position:"top"});
    SVG(
      {
        canvas: sheet,
        params: { x: param.mm(4), y: param.int(2), mode: param.enum("a", ["a","b"]) },
      },
      ({ x, y }, _s, { Handle }) => {
        const at = {x, y};
        // @ts-expect-error The two axes must be distinct.
        <Handle id="same" at={at} vary={["x", "x"]} />;
        // @ts-expect-error An enum cannot vary continuously.
        <Handle id="mode" at={at} vary={["mode"]} />;
        // @ts-expect-error A solver cannot return strings for a numeric Param.
        <Handle id="wrong" at={at} solve={() => ({x:"four"})} />;
        return <>
          <Handle id="corner" at={at} vary={["x","y"]} />
          <Handle id="side" at={at} solve={({start, delta}) => ({x:start.params.x + delta.x})} />
        </>;
      },
    );
  `,
  )
  for (const tsc of compilers) {
    execFileSync(tsc, ["-p", "tsconfig.json", "--noEmit", "--types", "@elifba/sumi/prelude", "--lib", "ES2024,DOM"], {
      cwd,
      stdio: "inherit",
    })
  }
  writeFileSync(join(isolated, "dots.ts"), "export const value=1;")
  for (const binary of [cli, standalone]) {
    const invalid = spawnSync(binary, ["render", "pacman.tsx"], { cwd: isolated, encoding: "utf8" })
    assert.equal(invalid.status, 2)
    assert.equal(JSON.parse(invalid.stdout).diagnostics[0].code, "ambiguous-import")
  }
  await t.test("Browser PNG, wire data and isolated DOM mounts", async () => {
    const { chromium }: typeof import("playwright") = createRequire(resolve(pkg.bin.sumi))("playwright")
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage()
      await page.route("https://sumi.test/**", (route) =>
        route.request().url().endsWith("browser.js")
          ? route.fulfill({ path: join(cwd, "browser.js"), contentType: "text/javascript" })
          : route.fulfill({ body: "<!doctype html>", contentType: "text/html" }),
      )
      await page.goto("https://sumi.test/")
      const rendered = await page.evaluate(
        async ({ url, input, variant, messages, raster }) => {
          const module = await import(url)
          const canvas = document.createElement("canvas")
          async function pixels(bytes: Uint8Array<ArrayBuffer>) {
            const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
            canvas.width = bitmap.width
            canvas.height = bitmap.height
            const context = canvas.getContext("2d")
            if (!context) throw Error("No 2D context.")
            context.drawImage(bitmap, 0, 0)
            bitmap.close()
            return [
              canvas.width,
              canvas.height,
              ...context.getImageData(50, 45, 1, 1).data,
              context.getImageData(80, 23, 1, 1).data[3],
            ]
          }
          return {
            browserPNG: await pixels(await module.face()),
            thumbnail: (await pixels(await module.thumbnail())).slice(0, 2),
            hostPNG: raster && (await pixels(new Uint8Array(raster))),
            svg: module.svg,
            preview: module.preview,
            mounts: module.mounts(),
            variant: module.decodeVariant(variant),
            packets: [
              ...messages.slice(0, 3).map((value: unknown) => module.decodeFeedback(value)),
              ...messages.slice(3, 5).map((value: unknown) => module.decodeOverlay(value)),
              module.decodeAttention(messages[5]),
            ],
            measurements: await module.measurements(),
            gaps: module.gaps,
            imported: module.roundtrip(input),
            source: module.decompile(input),
            target: module.decompile(input, { target: "#ZIGZ" }),
            rejected: module.rejected(),
            hashes: await module.digests,
            copperplate: module.copperplate,
            inventory: module.inventory,
            snapshot: module.snapshot,
            changes: module.changes,
            guideHashes: await module.guideHashes,
          }
        },
        {
          url: "https://sumi.test/browser.js",
          input: sample,
          variant: savedVariant,
          messages: packets,
          raster: face && Array.from(face),
        },
      )
      assert.deepEqual(rendered.thumbnail, [72, 48])
      assert.deepEqual(rendered.browserPNG, [180, 90, 128, 0, 128, 255, 0])
      if (face) assert.deepEqual(rendered.hostPNG, rendered.browserPNG)
      assert.deepEqual(rendered.packets, packets)
      const keys = ["#left_rib", "#right_rib", "#copy"]
      assert.deepEqual(rendered.preview, preview)
      assert.deepEqual(rendered.mounts, {
        samples: [
          { keys, fill: "rgb(255, 0, 0)", width: 5, isolated: true },
          { keys, fill: "rgb(0, 0, 255)", width: 9, isolated: true },
        ],
        rejected: true,
        replaced: true,
        origin: "derendered",
      })
      assert.equal(rendered.imported, roundtrip(sample))
      assert.deepEqual(rendered.variant, savedVariant)
      const { before, after, snapshot, expected: label, mismatch, stale } = rendered.measurements
      assert.deepEqual(before, ["needs-dom"])
      assert.equal(rendered.measurements.hidden, "unknown")
      assert.deepEqual(after, before)
      assert.ok(stale && mismatch)
      assert.ok(rendered.measurements.disconnected)
      const enriched = decodeScene(snapshot)
      assert.equal(enriched.sourceSha256, "f".repeat(64))
      assert.ok(enriched.previewPNG)
      const previewBytes = Buffer.from(enriched.previewPNG, "base64")
      assert.equal(previewBytes.readUInt32BE(16), 756)
      assert.equal(previewBytes.readUInt32BE(20), 378)
      const byId = (id: string) => enriched.nodes.find((node) => node.id === id)
      assert.ok(label.width > 0 && label.height > 0)
      for (const id of ["label", "group"]) {
        assert.deepEqual(byId(id)?.geometryBounds, label)
        assert.deepEqual(byId(id)?.inkBounds, label)
        assert.deepEqual(byId(id)?.boundsKind, { geometry: "dom", stroke: "analytic", ink: "dom" })
      }
      assert.equal(byId("dot")?.boundsKind.geometry, "analytic")
      assert.equal(byId("tilted")?.conservative, true)
      assert.equal(enriched.nodes[0]?.conservative, true)
      assert.equal(enriched.nodes[0]?.boundsKind.geometry, "dom")
      assert.equal(enriched.nodes[0]?.boundsKind.ink, "unknown")
      for (const id of ["clipped", "outlined", "word", "copy"]) assert.equal(byId(id)?.boundsKind.geometry, "dom")
      assert.equal(byId("clipped")?.boundsKind.ink, "unknown")
      assert.equal(byId("filtered")?.boundsKind.ink, "unknown")
      assert.equal(byId("line")?.boundsKind.ink, "dom")
      for (const id of ["empty", "invisible", "alpha"]) {
        assert.equal(byId(id)?.boundsKind.ink, "analytic", id)
        assert.equal(byId(id)?.inkBounds, null)
      }
      assert.equal(byId("mixed")?.boundsKind.ink, "dom")
      assert.deepEqual(byId("mixed")?.inkBounds, byId("only")?.inkBounds)
      assert.equal(byId("outlined")?.boundsKind.stroke, "unknown")
      assert.equal(byId("unit")?.boundsKind.geometry, "unknown")
      assert.equal(rendered.source, source)
      assert.equal(rendered.target, target)
      assert.deepEqual(
        rendered.rejected,
        unsafe.map(() => true),
      )
      assert.equal(rendered.svg, expected)
      assert.deepEqual(rendered.gaps, measured)
      assert.equal(rendered.copperplate, copperplate)
      assert.deepEqual(rendered.inventory, inventory)
      assert.equal(rendered.snapshot.nodes.length, 74)
      assert.equal(rendered.changes.verdict, "style-only")
      assert.equal(rendered.changes.styleOnlyChanged[0].after.fill, "#dbeafe")
      assert.equal(rendered.snapshot.nodes.at(-1).strokeWidthParam, "frameWidth")
      assert.deepEqual(rendered.guideHashes, guideHashes)
      const { geometryHash, styleHash } = result.provenance
      assert.deepEqual(rendered.hashes, { geometryHash, styleHash })
    } finally {
      await browser.close()
    }
  })
  await t.test("Packed consumer with --omit=optional runs library APIs and exits 6 on preamble", () => {
    const bare = mkdtempSync(join(tmpdir(), "sumi-bare-"))
    try {
      const tgz = readdirSync(resolve(".local/var/js/pkg")).find((name) => name.endsWith(".tgz"))
      assert.ok(tgz, "Missing packed archive")
      writeFileSync(join(bare, "package.json"), JSON.stringify({ name: "bare", private: true, type: "module" }))
      execFileSync(
        "npm",
        ["install", "--omit=optional", "--no-audit", "--no-fund", resolve(".local/var/js/pkg", tgz)],
        {
          cwd: bare,
          stdio: "pipe",
        },
      )
      const out = execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `import { SVG, exportSVG } from "@elifba/sumi"; console.log(exportSVG(SVG({ size: 10 })));`,
        ],
        { cwd: bare, encoding: "utf8" },
      )
      assert.match(out, /<svg/)
      const bareSample = join(bare, "a.svgx")
      writeFileSync(bareSample, 'export const doc = "Hello"\n<SVG size={10} />')
      const res = spawnSync(
        process.execPath,
        [join(bare, "node_modules/@elifba/sumi/cli/index.js"), "inspect", bareSample, "preamble"],
        { cwd: bare, encoding: "utf8" },
      )
      assert.equal(res.status, 6, res.stderr)
      assert.equal(JSON.parse(res.stdout).diagnostics[0].code, "backend-unavailable")
    } finally {
      rmSync(bare, { recursive: true, force: true })
    }
  })
})

function checkSkill(cwd: string, run: (...args: string[]) => string) {
  function commands(reference: string) {
    const guide = readFileSync(join(cwd, "references", reference + ".md"), "utf8")
    return Array.from(guide.matchAll(/\x60{3}sh\n([^\x60]+)\x60{3}/g)).flatMap(([, block]) =>
      block!
        .trim()
        .split("\n")
        .map((command) => {
          const [program, ...args] = command.split(" ")
          assert.ok(program === "sumi" || program === "svgx")
          if (program === "svgx") return run(program, ...args)
          return JSON.parse(run(...args.map((arg) => arg.replaceAll("'", ""))))
        }),
    )
  }
  const [preview, raised, verified] = commands("paths")
  assert.equal(preview.result.beforeBounds.y, 6)
  assert.equal(preview.result.afterBounds.y, 4)
  assert.deepEqual(preview.result.affected, ["#arch", "#copy/#arch"])
  assert.equal(raised.provenance.geometryHash, verified.provenance.geometryHash)
  const [narrow, wide] = commands("layout")
  assert.equal(narrow.match(/href="#dot"/g)?.length, 8)
  assert.equal(wide.match(/href="#dot"/g)?.length, 16)
  const [matrix, batch, , , comparison] = commands("inspect")
  assert.deepEqual(matrix.result.axes.span.values, [45, 46])
  assert.deepEqual(
    batch.items.map((item: { svg: string }) => item.svg),
    [narrow, wide],
  )
  assert.equal(comparison.diff.verdict, "geometry-changed")
}
