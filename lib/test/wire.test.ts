import assert from "node:assert/strict"
import { test } from "node:test"
import { approvalKey, decodeFeedback, decodeOverlay, decodeAttention } from "@roktas/sumi/wire"
import { packets } from "./packets.ts"

const [draft, review, diff, batch, single, attention] = packets

test("The six protocol examples decode without adding omitted fields", () => {
  const readers = [decodeFeedback, decodeFeedback, decodeFeedback, decodeOverlay, decodeOverlay, decodeAttention]
  assert.equal(packets.length, readers.length)
  for (const [i, read] of readers.entries()) {
    const packet = packets[i]
    assert.deepEqual(read(structuredClone(packet)), packet)
    assert.throws(() => read({ ...packet, schemaVersion: packet.schemaVersion + "0" }))
    assert.throws(() => read({ ...packet, extra: true }))
    assert.throws(() => read({ ...packet, target: null }))
  }
  assert.equal(decodeFeedback(draft).locks, undefined)
  assert.deepEqual(decodeFeedback({ ...draft, locks: [] }).locks, [])
  assert.equal(decodeFeedback(review).review?.pins?.[0]?.detached, true)
  assert.throws(() => decodeFeedback({ ...review, matrixScope: { scopeVariants: ["left"] } }), /scope/)
  assert.equal(decodeAttention(attention, single).reply?.questionId, "q1")
})

test("Diff picks, regions and live updates preserve side and revision", () => {
  const keys = ["A", "B"].map((side) => ({ side, stableKey: "#same" }))
  const liveAttention = {
    ...attention,
    surface: "diff",
    revision: diff.revision,
    side: "B",
    target: diff.diffIntent.b,
  }
  const input = { ...diff, diffIntent: { ...diff.diffIntent, keys }, liveAttention }
  assert.deepEqual(decodeFeedback(input).diffIntent?.keys, keys)
  for (const invalid of [{ keys: [{ stableKey: "#same" }] }, { regions: [{ xMm: 1, yMm: 1, wMm: 5, hMm: 3 }] }])
    assert.throws(() => decodeFeedback({ ...input, diffIntent: { ...diff.diffIntent, ...invalid } }), /side/)
  assert.throws(() => decodeFeedback({ ...input, liveAttention: { ...liveAttention, side: "A" } }), /target/)
  assert.throws(() => decodeAttention({ ...attention, surface: "diff" }), /side/)
  assert.throws(() => decodeOverlay({ ...single, surface: "diff" }), /side/)
  assert.throws(() => decodeOverlay(single, { ...single, revision: "stale" }), /Stale/)
  assert.throws(() => decodeAttention(attention, { ...single, target: { drawing: "other.tsx" } }), /target/)
})

test("A ghost batch preserves cell order and binds approval to host-owned inputs", () => {
  const [ghost] = batch.primitives
  const [front, left] = ghost.cells
  const update = (cells: unknown[], extra = {}) => ({ ...batch, primitives: [{ ...ghost, cells, ...extra }] })
  const matrix = { kind: "assembly", variantIds: ["front", "left"], scopeVariants: ["front", "left"] }
  const active = { ...batch, preview: "first", matrix }
  const key = approvalKey(batch, "A", active)
  assert.equal(key, approvalKey(decodeOverlay(batch), "A", active))
  assert.notEqual(key, approvalKey(batch, "A", { ...active, preview: "second" }))
  assert.notEqual(key, approvalKey(update([left, front]), "A", active))
  const partial = { ...active, matrix: { ...matrix, scopeVariants: ["front"] } }
  assert.throws(() => approvalKey(update([front]), "A", partial), /scope/)
  const local = { ...active, matrix: { ...matrix, kind: "collection" } }
  assert.notEqual(
    approvalKey(update([front]), "A", local),
    approvalKey(update([front]), "A", { ...partial, matrix: { ...partial.matrix, kind: "collection" } }),
  )
  const conflicting = update([front, { ...left, patch: { params: { width: 125 } } }])
  assert.throws(() => approvalKey(conflicting, "A", active), /Conflicting/)
  assert.ok(approvalKey(conflicting, "A", local))
  assert.throws(() => approvalKey(update([{ ...front, variantId: "back" }]), "A", active), /Unknown/)
  assert.throws(() => approvalKey(single, "q1", { ...single, preview: "first" }), /editable/)
  for (const invalid of [
    update([]),
    update([front, front]),
    update([front], { patch: front.patch }),
    update([{ ...front, patch: { params: { width: NaN } } }]),
    update([{ ...left, patch: { style: { "#x": { opacity: 2 } } } }]),
    { ...batch, primitives: [ghost, ghost] },
    { ...batch, target: review.target },
  ])
    assert.throws(() => decodeOverlay(invalid))
})

test("Wire decoders reject malformed nested data without invoking accessors", () => {
  for (const points of [
    [{ xMm: 5, yMm: Infinity }],
    [{ xMm: 1, yMm: 2, pressure: 1.1 }],
    [{ xMm: 1, yMm: 2, unknown: true }],
  ])
    assert.throws(() => decodeFeedback({ ...draft, draft: { strokes: [{ points }] } }))
  assert.throws(() => decodeFeedback({ ...draft, review: { pins: [] } }))
  assert.throws(() => decodeFeedback({ ...review, target: { drawing: "a", matrix: "b" } }))
  assert.throws(() => decodeFeedback({ ...review, variant: { schemaVersion: "sumi.variant/1" } }))
  for (const change of [
    { cursorMm: [0] },
    { cursorMm: [1, Infinity] },
    { cycle: { index: 1, hits: ["#use"] } },
    { reply: { ...attention.reply, apply: true } },
  ])
    assert.throws(() => decodeAttention({ ...attention, ...change }))
  let called = false
  const getter = {
    get kind() {
      called = true
      return "ghost"
    },
  }
  for (const primitive of [
    getter,
    { kind: "constructor" },
    { kind: "callout", id: "a", text: "Select one" },
    { kind: "dimension", id: "b", fromMm: [1, 2] },
    { kind: "construction", id: "c", pointsMm: [[1, 2]] },
  ])
    assert.throws(() => decodeOverlay({ ...single, primitives: [primitive] }))
  assert.equal(called, false)
})

test("Saved constraints are validated separately from Variant edits", () => {
  const check = {
    id: "gaps",
    title: "Spacing",
    relation: "equalSpacing",
    axis: "x",
    toleranceMm: 0.01,
    targets: { kind: "fixed", keys: ["#a", "#b", "#c"] },
  }
  const proposal = { kind: "ghost", id: "C", check }
  const whole = decodeOverlay({ ...batch, primitives: [proposal] })
  const matrix = { kind: "collection", variantIds: ["front", "left"], scopeVariants: ["front"] } as const
  const approve = (variantIds: readonly string[], scopeVariants = variantIds) =>
    approvalKey(whole, "C", { ...whole, preview: "first", matrix: { ...matrix, variantIds, scopeVariants } })
  assert.ok(approve(matrix.variantIds))
  assert.throws(() => approve(matrix.variantIds, matrix.scopeVariants), /scope/)
  assert.throws(() => approve([]))
  assert.throws(() => approve(["bad/id"]))
  const cell = decodeOverlay({ ...whole, target: review.target })
  assert.ok(approvalKey(cell, "C", { ...cell, preview: "first", matrix }))
  const overlay = (change: object) => decodeOverlay({ ...single, primitives: [{ ...proposal, ...change }] })
  assert.ok(overlay({}))
  assert.throws(() => overlay({ patch: { params: { x: 1 } } }))
  assert.throws(() => overlay({ check: { ...check, targets: { kind: "fixed", keys: ["#a", "#b"] } } }))
  const constraints = [{ status: "confirmed", check }]
  assert.deepEqual(decodeFeedback({ ...review, review: { constraints } }).review?.constraints, constraints)
})
