import assert from "node:assert/strict";
import { test } from "node:test";
import { Canvas, SVG, Style, drawing, hashes, renderSVG, type Rules } from "moyo";
import { jsx } from "moyo/jsx-runtime";

const canvas = Canvas({ width: 60, height: 60 });
function page(rules: Rules) {
  return renderSVG(
    SVG({
      canvas,
      children: [
        Style({ rules }),
        jsx("text", { id: "PLACEHOLDER-CODE", class: "code", children: "123" }),
        jsx("text", { id: "EMBED-CHARS", class: "code", children: "A" }),
      ],
    }),
  );
}

function labels(fontSize = 2.8, fill = "red", overflow: "visible" | "hidden" = "hidden") {
  return page({
    "#PLACEHOLDER-CODE": { fill },
    ".code": {
      fontFamily: "Operator Mono Lig",
      fontSize,
      fontWeight: 300,
      letterSpacing: "-0.01235pt",
      textAnchor: "end",
      overflow,
      fill: "black",
    },
    "#EMBED-CHARS": { fill: "blue" },
  });
}
test("Page labels share type metrics and override paint by ID", async () => {
  const first = labels();
  assert.match(first.svg, /font-family: "Operator Mono Lig";\n      font-size: 2\.8px;/);
  assert.match(first.svg, /letter-spacing: -0\.0124pt;/);
  assert.equal(first.ids.get("PLACEHOLDER-CODE")?.css.fill, "red");
  assert.equal(first.ids.get("EMBED-CHARS")?.css.fill, "blue");
  const original = await hashes(first, canvas);
  const larger = await hashes(labels(3), canvas);
  assert.notEqual(original.geometryHash, larger.geometryHash);
  assert.equal(original.styleHash, larger.styleHash);
  for (const tree of [labels(2.8, "green"), labels(2.8, "red", "visible")]) {
    const changed = await hashes(tree, canvas);
    assert.equal(original.geometryHash, changed.geometryHash);
    assert.notEqual(original.styleHash, changed.styleHash);
  }
});

test("Typed CSS validates layout separately from Profile paint", () => {
  const values = page({ text: { fontFamily: "monospace", fontSize: "0.00001px", letterSpacing: 2 } }).rules[0]
    ?.declarations;
  assert.deepEqual(values, { "font-family": "monospace", "font-size": "0", "letter-spacing": "2px" });
  for (const block of [
    { fontSize: -1 },
    { fontSize: "-0px" },
    { fontSize: "2" },
    { letterSpacing: "1e2px" },
    { fontWeight: 0 },
    { fontFamily: "A; B" },
  ]) {
    assert.throws(() => page({ text: block }), /Invalid/);
  }
  const profiles = { bad: { text: { fill: "red", fontSize: 4 } } };
  assert.throws(() => drawing({ params: {}, profiles, render: () => SVG({ canvas }) }), /Profile/);
});
