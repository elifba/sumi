import assert from "node:assert/strict"
import { test } from "node:test"
import { Canvas, SVG, Scene, matrix, param } from "@elifba/sumi"
import { element } from "@elifba/sumi/core"
import { check, policy, verify, verifySet } from "@elifba/sumi/audit"

const canvas = Canvas({ width: 50, height: 30 })
const card = SVG(
  {
    params: { width: param.mm(15) },
    canvas,
    checks: [
      {
        id: "width",
        scope: "scene",
        title: "Limit card width",
        thresholds: { max: 16 },
        run({ params }) {
          return {
            status: params.width > 16 ? "fail" : "pass",
            targets: ["#box"],
            measured: { value: params.width, unit: "mm" },
            detail: "Card width.",
          }
        },
      },
    ],
  },
  ({ width }) => element("rect", { id: "box", x: 1, y: 1, width, height: 10 }),
)

const pair = check({
  id: "pair",
  title: "Match card widths",
  scope: "matrix",
  run(cells) {
    const [a, b] = cells
    const same = a?.params.width === b?.params.width
    return {
      status: same ? "pass" : "fail",
      targets: cells.map((cell) => cell.variantId),
      measured: { value: cells.length, unit: "cards" },
      detail: "Compare the pair.",
    }
  },
})

test("Drawing Checks follow each cell while a whole-set Check needs its peers", () => {
  const declared = policy([pair])
  const cards = matrix({
    drawing: card,
    axes: { width: [15, 18] },
    policy: declared,
    variantId: ({ width }) => "card" + width,
  })
  const cells = cards.expand().cells
  const inputs = cells.map((cell) => {
    const selection = cell.resolve()
    return { ...selection, variantId: cell.variantId, scene: Scene(cell.render(selection)) }
  })
  const reports = inputs.map((input) => verify(input, { checks: card.checks, policy: declared }))
  assert.deepEqual(
    reports.map((report) => report.findings[0]?.status),
    ["pass", "fail"],
  )
  assert.equal(reports[0]?.findings[0]?.id, reports[1]?.findings[0]?.id)
  assert.deepEqual(reports[0]?.uncertifiedChecks, ["pair"])
  const set = verifySet(inputs, declared)
  assert.equal(set.length, 1)
  assert.equal(set[0]?.status, "fail")
  assert.deepEqual(set[0]?.targets, ["card15", "card18"])
  assert.equal(cells[0]?.policy, declared)
  assert.deepEqual(cells[1]?.checks, card.checks)
})

test("Policy extensions preserve baseline thresholds and reject conflicting Check definitions", () => {
  const base = policy([...card.checks, pair])
  const entry = card.checks[0]
  assert.ok(entry)
  const changed = base.extend({ override: [{ ...entry, thresholds: { max: 17 } }], disable: ["pair"] })
  assert.deepEqual(changed.relaxedFrom, [
    { id: "pair", scope: "matrix", title: pair.title, operation: "disable" },
    { id: "width", scope: "scene", title: entry.title, thresholds: { max: 16 }, operation: "override" },
  ])
  assert.equal(policy.compose(base, base).checks.length, 2)
  assert.equal(policy.compose(changed, policy([pair])).relaxedFrom.length, 2)
  assert.throws(() => policy.compose(base, changed), /Conflicting/)
  assert.throws(() => base.extend({ disable: ["width"], add: [entry] }))
  assert.throws(() => base.extend({ override: [pair], disable: ["pair"] }))
  assert.throws(() => base.extend({ disable: ["missing"] }))
  assert.throws(() => policy([pair, pair]))
  assert.throws(
    () =>
      verify(
        { params: { width: 15 }, scene: Scene(card()), style: {}, rules: {} },
        { checks: card.checks, policy: base },
      ),
    /Duplicate/,
  )
})
