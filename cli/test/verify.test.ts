import assert from "node:assert/strict";
import { test } from "node:test";
import { setup } from "./setup.ts";

test("Matrix verification separates per-cell and whole-set results in JSON and JSON Lines", (t) => {
  const { run, read, write } = setup(t);
  const args = ["verify", "pair.tsx", "--matrix"];
  const result = run(...args, "--jsonl", "--output", "set.json");
  assert.equal(result.status, 4, result.stderr);
  assert.equal(result.stderr, "");
  const report = JSON.parse(read("set.json"));
  const lines = result.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(lines.length, 4);
  assert.deepEqual(lines[0], { type: "result", command: "verify", ...report.items[0] });
  assert.equal(lines[1].variantId, "back");
  assert.deepEqual(lines[2], { type: "set", command: "verify", exitCode: 4, setFindings: report.setFindings });
  assert.deepEqual(report.setFindings[0].measured, { value: -1, unit: "mm" });
  assert.deepEqual(lines[3], {
    type: "summary",
    succeeded: 2,
    failed: 0,
    setFailed: 1,
    setIncomplete: 0,
    exitCode: 4,
    diagnostics: report.diagnostics,
  });
  const single = run("verify", "pair.tsx", "--variant=front");
  assert.equal(single.status, 3, single.stderr);
  assert.deepEqual(JSON.parse(single.stdout).uncertifiedChecks, ["fit"]);
  assert.match(single.stderr, /incomplete-verification/);
  const composed = run(...args, "--set=width=9", "--policy=laser");
  assert.equal(composed.status, 0, composed.stderr);
  const { items, setFindings } = JSON.parse(composed.stdout);
  assert.equal(setFindings[0].status, "pass");
  assert.deepEqual(
    items[0].checks.map(({ id }: { id: string }) => id),
    ["withinCanvas", "fit", "duplicateSegments"],
  );
  write(
    "conflict.ts",
    'import {policy,withinCanvas} from "moyo/audit"; export default policy([withinCanvas("trim")]);',
  );
  const error = run(...args, "--policy=conflict.ts");
  assert.equal(error.status, 2);
  assert.match(error.stderr, /Conflicting Check/);
  assert.deepEqual(JSON.parse(error.stdout).items, []);
});

test("Verification combines local Checks, file Policies and strictly decoded saved Checks", (t) => {
  const { run, read, write } = setup(t);
  write(
    "local.tsx",
    `export default drawing({
    params:{x:param.mm(4)},checks:[{
      id:"local",scope:"scene",title:"Position",
      run({params}){return {status:params.x>2?"pass":"fail",targets:["#mark"],measured:{value:params.x,unit:"mm"},detail:"Minimum position."}}
    }],
    render({x}){return <SVG canvas={Canvas(Paper.a6)}><circle id="mark" cx={x} cy={5} r={1}/></SVG>}
  });`,
  );
  write(
    "press.ts",
    'import {builtin,minMargin} from "moyo/audit"; export default builtin.print.extend({disable:["withinCanvas"],add:[minMargin(1)]});',
  );
  const check = {
    id: "clear",
    title: "Edge",
    targets: { kind: "fixed", keys: ["#mark"] },
    relation: "minInkClearance",
    basis: "ink",
    box: "trim",
    minMm: 3,
  };
  const save = (id: string) =>
    write("edge.json", JSON.stringify({ schemaVersion: "moyo.checks/1", checks: [{ ...check, id }] }));
  save("clear");
  const args = ["verify", "local.tsx", "--checks=edge.json", "--policy=press.ts"];
  const ok = run(...args);
  assert.equal(ok.status, 0, ok.stderr);
  const data = JSON.parse(ok.stdout);
  assert.deepEqual(
    data.checks.map(({ id }: { id: string }) => id),
    ["local", "clear", "minMargin"],
  );
  assert.equal(data.relaxedFrom[0].operation, "disable");
  const failed = run(...args, "--set=x=2", "--output=report.json");
  assert.equal(failed.status, 4, failed.stderr);
  assert.equal(read("report.json"), failed.stdout);
  assert.deepEqual(
    JSON.parse(failed.stdout).findings.map(({ status }: { status: string }) => status),
    ["fail", "fail", "pass"],
  );
  assert.equal(run(...args, "--checks=edge.json").status, 2);
  assert.equal(run(...args, "--output=edge.json", "--overwrite").status, 6);
  for (const id of ["local", "minMargin"]) {
    save(id);
    assert.equal(run(...args).status, 2);
  }
  write("edge.json", "export default {};");
  assert.equal(run(...args).status, 2);
  assert.equal(run("render", "local.tsx", "--policy=laser").status, 2);
  assert.equal(run("verify", "local.tsx", "--precision=3").status, 2);
});

test("External SVG verification preserves unavailable evidence and the untrusted input path", (t) => {
  const { run, write } = setup(t);
  write("text.svg", '<svg xmlns="http://www.w3.org/2000/svg"><text>Hi</text></svg>');
  const unknown = run("verify", "text.svg", "--policy", "print", "--jsonl");
  assert.equal(unknown.status, 3, unknown.stderr);
  const [detail, summary] = unknown.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(detail.provenance, null);
  assert.equal(detail.findings[0].status, "needs-dom");
  assert.equal(summary.exitCode, 3);
  assert.equal(run("verify", "text.svg", "--set=x=3").status, 2);
  write("text.svg", '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>');
  assert.equal(run("verify", "text.svg").status, 2);
});

test("ParallelPen passes plotter review for every outlined cell and fails only for filled bands", (t) => {
  const { run } = setup(t);
  const result = run("verify", "parallel.tsx", "--matrix", "--policy=plotter");
  assert.equal(result.status, 4, result.stderr);
  const { items } = JSON.parse(result.stdout);
  assert.equal(items.length, 22);
  for (const { variantId, findings } of items) {
    assert.equal(findings[0].status, "pass");
    assert.equal(findings[1].checkId, "noFill");
    assert.equal(findings[1].status, variantId.includes("outlined") ? "pass" : "fail");
  }
});

test("Copperplate preserves SVG bytes, occurrence keys and Findings across cell order and isolation", (t) => {
  const { run, write } = setup(t);
  function sheets(...angles: number[]) {
    write(
      "sheets.ts",
      `import drawing from "./copperplate.js";
      export default matrix({drawing,axes:{slant:[${angles}]},variantId:({slant})=>"s"+slant});`,
    );
    function batch(command: string, ...args: string[]) {
      const result = run(command, "sheets.ts", "--matrix", ...args);
      assert.equal(result.status, command === "verify" ? 4 : 0, result.stderr);
      const { items } = JSON.parse(result.stdout);
      assert.deepEqual(
        items.map((item: { variantId: string }) => item.variantId),
        angles.map((angle) => "s" + angle),
      );
      return items;
    }
    const renders = batch("render");
    const scenes = batch("inspect", "snapshot");
    const reports = batch("verify", "--policy=laser");
    return angles.map((_, i) => ({
      svg: renders[i].svg,
      keys: scenes[i].snapshot.nodes.map((node: { stableKey: string }) => node.stableKey),
      findings: reports[i].findings,
    }));
  }
  const isolated = [...sheets(55), ...sheets(60)];
  assert.notEqual(isolated[0]?.svg, isolated[1]?.svg);
  assert.deepEqual(sheets(55, 60), isolated);
  assert.deepEqual(sheets(60, 55), isolated.toReversed());
});

test("Copperplate exposes the same coincident cuts under print and plotter review", (t) => {
  const { run, write } = setup(t);
  for (const name of ["print", "plotter"]) {
    write(
      "grid.ts",
      `import {builtin,duplicateSegments} from "moyo/audit";
      export default builtin.${name}.extend({add:[duplicateSegments()]});`,
    );
    const result = run("verify", "copperplate.tsx", "--policy=grid.ts");
    assert.equal(result.status, 4, result.stderr);
    const { findings } = JSON.parse(result.stdout);
    assert.deepEqual(findings.at(-1).measured, { value: 7, unit: "segments" });
    assert.equal(findings.at(-1).status, "fail");
    assert.equal(
      findings.some(({ checkId }: { checkId: string }) => checkId === "noFill"),
      name === "plotter",
    );
  }
});
