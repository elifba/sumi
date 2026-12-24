import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createInterface } from "node:readline"
import type { PathQuery } from "@roktas/sumi/scene"
import { decodeAttention, decodeDiff, decodeOverlay } from "@roktas/sumi/wire"

export async function session(binary: string, cwd: string, packed = true) {
  const child = spawn(binary, ["mcp"], { cwd, stdio: ["pipe", "pipe", "ignore"] })
  const closed = once(child, "close")
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let id = 0
  function send(method: string, params: object, reply = true) {
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params, ...(reply && { id: ++id }) }) + "\n")
  }
  async function request(method: string, params: object = {}) {
    send(method, params)
    const line = await lines.next()
    assert.ok(!line.done)
    const frame = JSON.parse(line.value)
    assert.equal(frame.jsonrpc, "2.0")
    assert.equal(frame.id, id)
    assert.ok(frame.result, JSON.stringify(frame.error))
    return frame.result
  }
  async function call(name: string, values: object, argv?: string[]) {
    const result = await request("tools/call", { name, arguments: values })
    const data = result.structuredContent
    assert.deepEqual(JSON.parse(result.content[0].text), data)
    assert.equal(result.isError, !data.ok)
    if (argv) {
      const fresh = spawnSync(binary, [name, ...argv], { cwd, encoding: "utf8" })
      assert.equal(fresh.status, data.exitCode, fresh.stderr)
      assert.deepEqual(data, JSON.parse(fresh.stdout))
    }
    return data
  }
  try {
    child.stdin.write("\n")
    send("tools/list", {})
    const early = await lines.next()
    assert.ok(!early.done)
    assert.equal(JSON.parse(early.value).error.code, -32600)
    const hello = await request("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "consumer", version: "1" },
    })
    assert.equal(hello.serverInfo.name, "sumi")
    send("notifications/initialized", {}, false)
    send("tools/call", { name: "render", arguments: { input: "missing.svgx" } })
    send("notifications/cancelled", { requestId: id }, false)
    const { tools } = await request("tools/list")
    assert.deepEqual(
      tools.map((tool: { name: string }) => tool.name),
      ["render", "inspect", "verify", "diff", "derender"],
    )
    for (const tool of tools)
      for (const key of ["jsonl", "help", "version"]) assert.ok(!(key in tool.inputSchema.properties))
    for (const [name, values] of [
      ["derender", { input: "-" }],
      ["diff", { inputA: "-", inputB: "-" }],
    ] as const) {
      const failure = await call(name, values)
      assert.equal(failure.diagnostics[0].code, "invalid-input")
    }
    for (const values of [
      { input: "x", inputA: "x", inputB: "y" },
      { input: "x", sequence: true, baseline: "ref" },
      { inputA: "x" },
      { input: "x", jsonl: true },
    ]) {
      const failure = await call("diff", values)
      assert.equal(failure.diagnostics[0].code, "invalid-flag")
    }
    assert.deepEqual(await request("ping"), {})
    writeFileSync(
      join(cwd, "title.svgx"),
      'SVG({params:{title:text("Title")},style:{ink:color("red")},size:20},(p,s)=><text fill={s.ink}>{p.title}</text>)',
    )
    for (const edits of [{ set: { title: 42 } }, { set: { title: false } }, { style: { ink: true } }]) {
      const bad = await call("render", { input: "title.svgx", ...edits })
      assert.equal(bad.diagnostics[0].code, "invalid-input")
    }
    const empty = await call("render", { input: "title.svgx", set: { title: "" }, style: { ink: "blue" } }, [
      "title.svgx",
      "--set=title=",
      "--style=ink=blue",
    ])
    assert.ok(empty.ok, JSON.stringify(empty))
    if (!packed) return
    const iris = readFileSync(join(cwd, "references/iris.md"), "utf8")
    const [attention, at, move, proposal] = Array.from(iris.matchAll(/\x60{3}json\n([^\x60]+)\x60{3}/g), ([, body]) =>
      JSON.parse(body!),
    )
    const active = { surface: "single", revision: "r4", target: { drawing: at.input } } as const
    const focus = decodeAttention(attention, active)
    assert.deepEqual(focus.selections, [{ kind: "pick", stableKey: at.query.stableKey }])
    assert.equal(focus.hoveredStableKey, at.query.other)
    assert.equal(move.query.stableKey, at.query.stableKey)
    const { result: selected } = await call("inspect", at)
    assert.deepEqual(selected.location.pointMm, { x: 30, y: 58 })
    assert.deepEqual(selected.corresponding.pointMm, { x: 30, y: 6 })
    const { result: preview } = await call("inspect", move)
    assert.deepEqual(preview.affected, ["#arch", "#copy/#arch"])
    const overlay = decodeOverlay(proposal, active)
    assert.throws(() => decodeOverlay(proposal, { ...active, revision: "r5" }))
    const ghost = overlay.primitives.find((item) => item.kind === "ghost")
    assert.ok(ghost?.patch?.params)
    const { result: candidate } = await call("inspect", { ...at, set: ghost.patch.params })
    assert.equal(candidate.location.pointMm.y, 60)
    assert.equal(candidate.corresponding.pointMm.y, 4)
    assert.deepEqual(preview.edgesMm[0].to, candidate.location.pointMm)
    for (const fraction of [0, 1]) {
      const feet = { ...at, query: { ...at.query, where: { fraction } } }
      const { result: before } = await call("inspect", feet)
      const { result: after } = await call("inspect", { ...feet, set: ghost.patch.params })
      assert.equal(before.location.pointMm.y, 36)
      assert.equal(before.corresponding.pointMm.y, 28)
      assert.deepEqual(after.location.pointMm, before.location.pointMm)
      assert.deepEqual(after.corresponding.pointMm, before.corresponding.pointMm)
    }

    const variants = tools.find((tool: { name: string }) => tool.name === "inspect").inputSchema.properties.query.oneOf
    const input = "arch.svg",
      stableKey = "#arch",
      byMm = { x: 0, y: 1 }
    writeFileSync(
      join(cwd, input),
      '<svg width="20mm" height="20mm" viewBox="0 0 20 20"><path id="arch" d="M1 9C1 1 9 1 9 9"/></svg>',
    )
    const samples = {
      at: { op: "at", stableKey, where: { t: 0 } },
      contact: { op: "contact", stableKey, where: { fraction: 1 }, other: stableKey },
      ticks: { op: "ticks", stableKey, stepMm: 4, lengthMm: 1 },
      nearest: { op: "nearest", stableKey, pointMm: byMm },
      move: { op: "move", stableKey, where: { distanceMm: 0 }, byMm },
      pull: { op: "pull", stableKey, where: { fraction: 0.5 }, byMm },
      control: { op: "control", stableKey, node: 0, side: "out", byMm },
    } satisfies Record<PathQuery["op"], PathQuery>
    for (const query of Object.values(samples)) {
      const schema = variants.find(
        (v: { properties?: { op: { const: string } } }) => v.properties?.op.const === query.op,
      )
      assert.deepEqual(schema.required.toSorted(), Object.keys(query).toSorted())
      const fields = schema.properties
      if (query.op === "at" || query.op === "pull") {
        const [, , fraction, distance] = fields.where.oneOf
        const range =
          query.op === "pull"
            ? { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 1 }
            : { type: "number", minimum: 0, maximum: 1 }
        assert.deepEqual(fields.where.oneOf[1].properties.t, range)
        assert.deepEqual(fraction.properties.fraction, range)
        assert.deepEqual(
          distance.properties.distanceMm,
          query.op === "pull" ? { type: "number", exclusiveMinimum: 0 } : { type: "number", minimum: 0 },
        )
      }
      if (query.op === "ticks") {
        assert.equal(fields.stepMm.exclusiveMinimum, 0)
        assert.equal(fields.lengthMm.exclusiveMinimum, 0)
      }
      const result = await call("inspect", { input, query })
      assert.equal(result.result?.op, query.op, JSON.stringify(result.diagnostics))
    }
    for (const query of [
      { ...samples.at, where: { t: -1 } },
      { ...samples.at, where: { fraction: 1.1 } },
      { ...samples.at, where: { distanceMm: -1 } },
      { ...samples.pull, where: { t: 1 } },
      { ...samples.ticks, stepMm: 0 },
      { ...samples.ticks, lengthMm: 0 },
    ]) {
      const failure = await call("inspect", { input, query })
      assert.equal(failure.diagnostics[0].code, "invalid-query")
    }
    const ticks = { op: "ticks", stableKey: "#ENTR", stepMm: 1, lengthMm: 2 }
    const marks = await call("inspect", { input: "sample.svg", query: ticks }, ["sample.svg", JSON.stringify(ticks)])
    assert.ok(marks.result.linesMm.length > 2)
    await call("derender", { input: "sample.svg", target: "#ZIGZ" }, ["sample.svg", "--target=#ZIGZ"])
    await call("derender", { input: "sample.svg" }, ["sample.svg"])
    const trace = await call("inspect", { input: "copperplate.tsx", query: "trace(#frame)" }, [
      "copperplate.tsx",
      "trace(#frame)",
    ])
    assert.equal(trace.result.binding.param, "frameWidth")
    const view = await call("render", { input: "cell.json", crop: "0,0,20,20,4" }, ["cell.json", "--crop=0,0,20,20,4"])
    assert.equal(view.crop.zoom, 4)
    for (const query of ["sensitivity()", "sweep(slantStep,4..6,1)"]) {
      const trials = await call("inspect", { input: "cell.json", query }, ["cell.json", query])
      assert.ok(trials.result.length >= 3)
    }
    const sheetProof = await call("render", { input: "cell.json", proof: true, profile: "filled", paper: "a3" }, [
      "cell.json",
      "--proof",
      "--paper=a3",
      "--profile=filled",
    ])
    assert.equal(sheetProof.proof.profile, "filled")
    assert.notEqual(sheetProof.provenance.styleHash, sheetProof.proof.printedStyleHash)
    await call(
      "render",
      { input: "label.tsx", set: { paper: "a4", landscape: true, position: "right" }, precision: 6 },
      ["label.tsx", "--set=paper=a4", "--set=landscape=true", "--set=position=right", "--precision=6"],
    )
    const docs = await call("inspect", { input: "row.svgx", query: "doc(#row)" }, ["row.svgx", "doc(#row)"])
    assert.equal(docs.result.entries[0].text, "Row")
    await call("inspect", { input: "row.svgx", query: "snapshot" }, ["row.svgx", "snapshot"])
    await call("inspect", { input: "pacman.tsx", query: "snapshot" }, ["pacman.tsx", "snapshot"])
    await call("verify", { input: "pair.tsx", matrix: true }, ["pair.tsx", "--matrix"])
    await call("verify", { input: "pair.tsx", matrix: true, fix: true }, ["pair.tsx", "--matrix", "--fix"])
    await call("verify", { input: "pair.tsx", variant: "front" }, ["pair.tsx", "--variant=front"])
    const pairs = await call("diff", { input: "parallel.tsx", sequence: true, lock: ["#band"] }, [
      "parallel.tsx",
      "--sequence",
      "--lock=#band",
    ])
    assert.equal(pairs.exitCode, 5)
    assert.equal(decodeDiff(pairs.items[0].diff).verdict, "style-only")
    for (const x of [0, 1]) {
      writeFileSync(
        join(cwd, "cut" + x + ".tsx"),
        `export default <SVG canvas={Canvas(Paper.a6)}>
        <path id="cut" d="M1 1L4 5" transform="translate(${x} 0)"/></SVG>;`,
      )
    }
    const changed = await call("diff", { inputA: "cut0.tsx", inputB: "cut1.tsx", lock: ["#cut"] }, [
      "cut0.tsx",
      "cut1.tsx",
      "--lock=#cut",
    ])
    assert.deepEqual(decodeDiff(changed.diff).lockViolations, [{ target: "#cut", reason: "moved" }])
    const guarded = await call("diff", { input: "cut1.tsx", baseline: "cut0.tsx", lock: ["#cut"] }, [
      "cut1.tsx",
      "--baseline=cut0.tsx",
      "--lock=#cut",
    ])
    assert.deepEqual(guarded.diff, changed.diff)
    const sheet = "dotsheet.tsx"
    writeFileSync(
      join(cwd, sheet),
      'import {x} from "./coordinate.js"; export default <SVG canvas={Canvas(Paper.a6)}><circle id="dot" cx={x} cy={5} r={1}/></SVG>;',
    )
    const draw = async (x: number) => {
      writeFileSync(join(cwd, "coordinate.ts"), "export const x=" + x + ";")
      const rendered = await call("render", { input: sheet }, [sheet])
      assert.ok(rendered.ok)
      const verified = await call("verify", { input: sheet, policy: "print" }, [sheet, "--policy=print"])
      return { rendered, verified }
    }
    const first = await draw(5),
      last = await draw(0)
    assert.notEqual(first.rendered.svg, last.rendered.svg)
    assert.notEqual(first.rendered.provenance.sourceSha256, last.rendered.provenance.sourceSha256)
    assert.equal(first.verified.exitCode, 0)
    assert.equal(last.verified.exitCode, 4)
    const nul = await call("render", { input: sheet, set: { nested: { bad: "a\0b" } } })
    assert.equal(nul.exitCode, 2)
    assert.equal(nul.diagnostics[0].code, "invalid-flag")
  } finally {
    child.stdin.end()
    const [code] = await closed
    assert.equal(code, 0)
  }
}
