import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { parse, scheduleOf, withBasics, type Files } from "./helpers/project.ts";

const WORK_AREA = `code "Work Area"
    scope global
    max-length 10
    secure yes
    sort-order 2
    value N "North Lot" sort-order 10 color 9999FF
    value "S 1" "South Lot" sort-order 20
    value X sort-order 30
`;

const diagnosticsOf = (files: Files) => parse(withBasics(files)).diagnostics.map((d) => [d.code, d.where]);
const codeFile = (lines: string) => diagnosticsOf({ "codes/a.cpm": `code Area\n${lines}` }).map(([code]) => code);

describe("criterion 1: a code file loads", () => {
  test("the spec's Work Area block loads with no diagnostics", () => {
    const [code, ...more] = scheduleOf(withBasics({ "codes/Work Area.cpm": WORK_AREA })).codes;
    assert.deepEqual(more, []);
    assert.ok(code);
    const { values, source, ...type } = code;
    assert.deepEqual(type, { name: "Work Area", scope: "global", maxLength: 10, secure: true, sortOrder: 2 });
    assert.deepEqual(source, { file: "codes/Work Area.cpm", line: 1 });
    assert.deepEqual(
      values.map(({ source: _source, ...value }) => value),
      [
        { value: "N", description: "North Lot", sortOrder: 10, color: "9999FF" },
        { value: "S 1", description: "South Lot", sortOrder: 20 },
        { value: "X", description: "", sortOrder: 30 },
      ],
    );
    assert.deepEqual(values.map((value) => value.source?.line), [6, 7, 8]);
  });

  test("sort-order and color may come in either order, and color keeps its letter case", () => {
    const [code] = scheduleOf(withBasics({ "a.cpm": "code Area\n    value N color 99ff99 sort-order 10\n" })).codes;
    assert.deepEqual(code?.values.map(({ sortOrder, color }) => ({ sortOrder, color })), [{ sortOrder: 10, color: "99ff99" }]);
  });
});

test("criterion 2: code Phase alone takes the defaults", () => {
  const [code] = scheduleOf(withBasics({ "codes/Phase.cpm": "code Phase\n" })).codes;
  assert.ok(code);
  const { source: _source, ...type } = code;
  assert.deepEqual(type, { name: "Phase", scope: "project", secure: false, values: [] });
});

describe("criterion 4: one code per file", () => {
  test("a second code block gives C0104 on it", () => {
    assert.deepEqual(diagnosticsOf({ "codes/a.cpm": "code Area\n    value N\n\ncode Phase\n" }), [["C0104", { file: "codes/a.cpm", line: 4 }]]);
  });

  test("an activity in a code file gives C0104", () => {
    assert.deepEqual(diagnosticsOf({ "codes/a.cpm": 'code Area\n\nA1 "x" 1d\n' }), [["C0104", { file: "codes/a.cpm", line: 3 }]]);
  });

  test("a code line in an activity file gives C0101, quoted name or not", () => {
    for (const line of ["code Phase", 'code "Work Area"', "code"]) {
      const { diagnostics } = parse(withBasics({ "a.cpm": `A1 "x" 1d\n\n${line}\n    value N\n` }));
      assert.deepEqual(
        diagnostics.map((d) => [d.code, d.where, d.message]),
        [["C0101", { file: "a.cpm", line: 3 }, "A code goes in its own file: start a new file with this code line"]],
        line,
      );
    }
  });
});

describe("criterion 5: bad values", () => {
  test("a bad scope, max-length, secure, sort-order or color gives C0302", () => {
    for (const line of ["scope company", "max-length 0", "max-length 61", "max-length 2.5", "secure maybe", "sort-order 1.5", "value N color 9999F", "value N sort-order x", "scope global eps"]) {
      assert.deepEqual(codeFile(`    ${line}\n`), ["C0302"], line);
    }
  });

  test("color #9999FF is a comment (C0904), and leaves color with no value (C0302)", () => {
    assert.deepEqual(codeFile("    value N color #9999FF\n"), ["C0302", "C0904"]);
  });

  test("an unknown property gives C0105 with a suggestion; an unknown word on a value line gives C0105", () => {
    const { diagnostics } = parse(withBasics({ "codes/a.cpm": "code Area\n    max-lenght 2\n" }));
    assert.deepEqual(diagnostics.map((d) => [d.code, d.suggestion]), [["C0105", "max-length"]]);
    assert.deepEqual(codeFile('    value N "North" colour 9999FF\n'), ["C0105"]);
    assert.deepEqual(codeFile('    value N sort-order 1 "North"\n'), ["C0105"]);
  });

  test("a property other than value written twice gives C0106, and so does a value option", () => {
    assert.deepEqual(codeFile("    secure yes\n    secure no\n"), ["C0106"]);
    assert.deepEqual(codeFile("    value N sort-order 1 sort-order 2\n"), ["C0106"]);
    assert.deepEqual(codeFile("    value N color 000000 color FFFFFF\n"), ["C0106"]);
  });

  test("a code name of 40 characters and a value of 60 load; 41 and 61 give C0204", () => {
    assert.deepEqual(diagnosticsOf({ "codes/a.cpm": `code ${"N".repeat(40)}\n    value ${"V".repeat(60)}\n` }), []);
    assert.deepEqual(diagnosticsOf({ "codes/a.cpm": `code ${"N".repeat(41)}\n` }), [["C0204", { file: "codes/a.cpm", line: 1 }]]);
    assert.deepEqual(codeFile(`    value ${"V".repeat(61)}\n`), ["C0204"]);
  });

  test("a description of 120 characters loads; 121 gives C0108", () => {
    assert.deepEqual(codeFile(`    value N "${"d".repeat(120)}"\n`), []);
    assert.deepEqual(codeFile(`    value N "${"d".repeat(121)}"\n`), ["C0108"]);
  });

  test("a missing or bad name or value gives C0204", () => {
    for (const source of ["code\n", "code a/b\n", 'code ""\n', "code Work Area\n", "code Area\n    value\n", 'code Area\n    value ""\n', "code Area\n    value a/b\n"]) {
      assert.deepEqual(diagnosticsOf({ "codes/a.cpm": source }).map(([code]) => code), ["C0204"], source);
    }
  });
});

describe("criteria 7 and 8 from text", () => {
  test("max-length 2 with value ABC gives C0513 on the value line", () => {
    assert.deepEqual(diagnosticsOf({ "codes/a.cpm": "code Area\n    max-length 2\n    value AB\n    value ABC\n" }), [["C0513", { file: "codes/a.cpm", line: 4 }]]);
  });

  test("two code Area files give C0514 on the second header", () => {
    assert.deepEqual(diagnosticsOf({ "codes/a.cpm": "code Area\n", "codes/b.cpm": "code Area\n" }), [["C0514", { file: "codes/b.cpm", line: 1 }]]);
  });

  test("two value N lines in one code give C0515 on the second", () => {
    assert.deepEqual(diagnosticsOf({ "codes/a.cpm": "code Area\n    value N\n    value S\n    value N\n" }), [["C0515", { file: "codes/a.cpm", line: 4 }]]);
  });

  test("values or codes mixing sort-order and none give C0516", () => {
    assert.deepEqual(diagnosticsOf({ "codes/a.cpm": "code Area\n    value N sort-order 10\n    value S\n" }), [["C0516", { file: "codes/a.cpm", line: 3 }]]);
    assert.deepEqual(diagnosticsOf({ "codes/a.cpm": "code Area\n    sort-order 1\n", "codes/b.cpm": "code Zone\n" }), [["C0516", { file: "codes/b.cpm", line: 1 }]]);
  });
});

describe("criterion 6: declare before use", () => {
  test("codes Phase=Site with no code Phase gives C0511 on the activity, suggesting a declared code", () => {
    const { diagnostics } = parse(withBasics({ "codes/phase.cpm": "code phase\n    value Site\n", "a.cpm": 'A1 "x" 1d\n    codes Phase=Site\n' }));
    assert.deepEqual(diagnostics.map((d) => [d.code, d.where, d.message, d.suggestion]), [
      ["C0511", { file: "a.cpm", line: 1 }, "Code Phase isn't declared: no code file starts code Phase", "phase"],
    ]);
  });

  test("with code Phase but no value Site, codes Phase=Stie gives C0512, suggesting Site", () => {
    const { diagnostics } = parse(withBasics({ "codes/phase.cpm": "code Phase\n    value Site\n", "a.cpm": 'A1 "x" 1d\n    codes Phase=Stie\n' }));
    assert.deepEqual(diagnostics.map((d) => [d.code, d.where, d.message, d.suggestion]), [["C0512", { file: "a.cpm", line: 1 }, "Code Phase has no value Stie", "Site"]]);
  });

  test("a declared code and value load", () => {
    const schedule = scheduleOf(withBasics({ "codes/phase.cpm": "code Phase\n    value Site\n", "a.cpm": 'A1 "x" 1d\n    codes Phase=Site\n' }));
    assert.deepEqual(schedule.activities[0]?.codes, [{ type: "Phase", value: "Site" }]);
  });
});
