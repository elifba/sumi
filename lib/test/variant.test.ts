import assert from "node:assert/strict"
import { test } from "node:test"
import { decodeVariant as read, decodeProvenance } from "@elifba/sumi/matrix"
import { decodeVariant } from "@elifba/sumi/wire"

const evidence = {
  sourceSha256: "1".repeat(64),
  inputsSha256: "2".repeat(64),
  geometryHash: "3".repeat(64),
  styleHash: "4".repeat(64),
  sumiVersion: "0.1.0",
}
const fields = {
  schemaVersion: "sumi.variant/1",
  precision: 6,
  profile: null,
  params: { count: 2, paper: { width: 10, height: 20, unit: "cm", name: "label" }, side: "left", border: true },
  style: {},
  rules: { ".mark": { fill: "red", dash: [1, 2] } },
}
const drawing = "../label.tsx"
const matrix = "cards.ts"
const variantId = "front"
const single = { ...fields, drawing, provenance: { ...evidence, drawing } }
const cell = { ...fields, matrix, variantId, provenance: { ...evidence, matrix, variantId, renderOrderIndex: 0 } }

test("Variant and Provenance agree on exactly one source", () => {
  for (const record of [single, cell]) {
    assert.deepEqual(read(record), record)
    assert.deepEqual(decodeVariant(JSON.parse(JSON.stringify(record))), record)
    assert.deepEqual(decodeProvenance(record.provenance), record.provenance)
  }
  for (const input of [
    { ...single, matrix },
    { ...cell, drawing },
    { ...single, drawing: "copy.tsx" },
    { ...cell, variantId: "back" },
    { ...single, provenance: cell.provenance },
    { ...cell, provenance: { ...cell.provenance, renderOrderIndex: -1 } },
    { ...cell, provenance: { ...evidence, matrix, variantId } },
  ])
    assert.throws(() => decodeVariant(input), TypeError)
  for (const id of ["", "#bad", "one two", "a/b"])
    assert.throws(() => decodeVariant({ ...cell, variantId: id, provenance: { ...cell.provenance, variantId: id } }))
  for (const path of ["/file", "C:/file", "x\0y", "dir\\file"])
    assert.throws(() => decodeVariant({ ...single, drawing: path, provenance: { ...evidence, drawing: path } }))
})

test("Variant preserves named Style, selector rules, lists and blank text across the wire", () => {
  const style = { ink: "blue", opacity: 0.5, visible: true }
  for (const record of [single, cell]) {
    const current = { ...record, params: { values: [1, 2], label: "" }, style }
    assert.deepEqual(decodeVariant(JSON.parse(JSON.stringify(current))), current)
    assert.throws(() => decodeVariant({ ...record, named: style }), TypeError)
    assert.throws(() => decodeVariant({ ...current, style: { opacity: Infinity } }), TypeError)
  }
})

test("The Variant decoder checks every input before replay", () => {
  const scoped = { ...single, rules: { "#left_rib": { fill: "red" } } }
  assert.deepEqual(decodeVariant(scoped), scoped)
  for (const selector of ["#_bad", "#a__b"])
    assert.throws(() => decodeVariant({ ...single, rules: { [selector]: { fill: "red" } } }), TypeError)
  for (const update of [
    { schemaVersion: "sumi.variant/2" },
    { hidden: true },
    { precision: 101 },
    { precision: 1.5 },
    { profile: "" },
    { params: { count: Infinity } },
    { params: { paper: { ...fields.params.paper, width: 0 } } },
    { params: { paper: { ...fields.params.paper, rotate: true } } },
    { params: [] },
    { provenance: { ...single.provenance, inputsSha256: "abc" } },
    { provenance: { ...single.provenance, styleHash: "A".repeat(64) } },
    { rules: { "*": {} } },
    { rules: { ".a .b": {} } },
    ...[{ opacity: 2 }, { fontSize: 10 }, { dash: [0] }, { stroke: "url(file)" }, { visible: 1 }].map((block) => ({
      rules: { "#mark": block },
    })),
  ])
    assert.throws(() => decodeVariant({ ...single, ...update }), TypeError)
})
