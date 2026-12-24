import assert from "node:assert/strict"
import { test } from "node:test"
import { inputCheck } from "@elifba/sumi/matrix"
import { parseDoc } from "@elifba/sumi/scene"
import { policy, isPolicy, repair, type Finding } from "@elifba/sumi/audit"

test("A suggested edit must change the inputs and pass the same Check", async () => {
  const [definition] = parseDoc("@define gap Clear space").definitions
  assert.ok(definition)
  const check = inputCheck(definition.name, definition.text, ({ gap }: { gap: number }) => ({
    status: gap < 2 ? "fail" : "pass",
    detail: definition.text,
    targets: [],
    measured: { value: gap, unit: "mm" },
  }))
  const rules = policy([])
  assert(isPolicy(rules))
  assert(!isPolicy({ ...rules }))
  const suggestion = { label: "Add space", patch: { params: { gap: 2 } }, safe: false }
  function review(gap: number) {
    const finding: Finding = {
      ...check.run({ params: { gap } }),
      id: "space",
      checkId: check.id,
      title: check.title,
      scope: "scene",
      suggest: [suggestion],
    }
    const provenance = {
      drawing: "dots.svgx",
      inputsSha256: String(gap).repeat(64),
      geometryHash: "a".repeat(64),
      styleHash: "b".repeat(64),
      sumiVersion: "0.1.0",
    }
    return { complete: true, setFindings: [], cells: [{ id: "front", findings: [finding], checks: [], provenance }] }
  }
  const initial = review(1)
  const result = await repair(initial, async (edits) => review(Number(edits.get("front")?.params?.gap)))
  assert.equal(result.patched, true)
  assert(result.safe.has(suggestion))
  assert.equal((await repair(initial, async () => initial)).patched, false)
})
