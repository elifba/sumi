import assert from "node:assert/strict"
import { test } from "node:test"
import { Paper, resolveParams as parameters, param, range, cm, mm } from "@elifba/sumi"

test("A range compares physical endpoints in the same unit", () => {
  assert.deepEqual(range(mm(20), cm(5)).default, [20, 5])
  assert.throws(() => range(cm(5), mm(20)), RangeError)
})

test("Paper choices preserve preset identity and compare all four custom fields", () => {
  const size = { width: 210, height: 297, unit: "mm", name: "a4" } as const
  const schema = { paper: param.paper(Paper.a4, [Paper.a4, Paper(size)]) }
  assert.deepEqual(parameters(schema), { paper: "a4" })
  assert.deepEqual(schema.paper.choices, ["a4", size])
  const input = { paper: { ...size } }
  const effective = parameters(schema, input)
  assert.deepEqual(effective, input)
  assert.ok(Object.isFrozen(effective.paper))
  assert.ok(!Object.isFrozen(input.paper))
  assert.throws(() => parameters({ paper: param.paper(Paper.a4, [Paper.a4]) }, input))
  for (const paper of [
    "A4",
    "a6",
    "name",
    "prototype",
    null,
    [],
    { ...size, other: 0 },
    { ...size, width: 209 },
    { ...size, height: 296 },
    { ...size, unit: "px" },
    { ...size, name: "custom" },
  ])
    assert.throws(() => parameters(schema, { paper }))
  assert.throws(() => param.paper(Paper.a6, [Paper.a4]))
  assert.throws(() => param.paper(Paper.a4, [Paper.a4, Paper.a4]))
})

test("Typed Params reject invalid external values without converting strings", () => {
  const schema = { label: param.enum("true", ["true", "1"]), visible: param.bool(true), count: param.int(2, [1, 5]) }
  assert.deepEqual(parameters(schema, { label: "1", visible: false }), { label: "1", visible: false, count: 2 })
  for (const value of [
    { label: true },
    { label: 1 },
    { visible: "false" },
    { visible: 0 },
    { count: null },
    { count: NaN },
    { count: undefined },
    { count: 1.5 },
    { count: 6 },
    { extra: 1 },
    [],
    null,
  ])
    assert.throws(() => parameters(schema, value))
  assert.throws(() => param.enum("a", ["a", "a"]))
  assert.throws(() => param.enum("", [""]))
})
