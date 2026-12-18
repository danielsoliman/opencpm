import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { codeOrder, codesInDisplayOrder, displayOrder, valuesInDisplayOrder, wbsInDisplayOrder } from "../src/schema/displayOrder.ts";
import type { CodeType, CodeValue, WbsCode } from "../src/schema/ids.ts";
import type { CodeDefinition, CodeValueEntry, WbsNode } from "../src/schema/schedule.ts";

const sorted = (codes: readonly string[]) => [...codes].sort(codeOrder);

const permutations = <T>(items: readonly T[]): T[][] =>
  items.length <= 1 ? [[...items]] : items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));

function assertOrder(expected: readonly string[]) {
  for (const input of permutations(expected)) assert.deepEqual(sorted(input), expected, `from ${JSON.stringify(input)}`);
}

describe("code order", () => {
  test("digits compare as numbers: 1, 2, 10", () => assertOrder(["1", "2", "10"]));

  test("A2 comes before A10", () => assertOrder(["A2", "A10"]));

  test("01 comes before 1", () => assertOrder(["01", "1"]));

  test("capitals come before lower case: Zone before area", () => assertOrder(["Zone", "area"]));

  test("a 25-digit run comes after a 24-digit one", () => {
    const short = "9".repeat(24);
    const long = `1${"0".repeat(24)}`;
    assertOrder([short, long]);
    assertOrder([`A${short}`, `A${long}`]);
  });

  test("two different codes never tie", () => {
    for (const [a, b] of [["01", "1"], ["A01", "A1"], ["1.0", "1.00"], ["0", "00"], ["", "0"]] as const) {
      assert.notEqual(codeOrder(a, b), 0, `${a} and ${b}`);
      assert.equal(Math.sign(codeOrder(a, b)), -Math.sign(codeOrder(b, a)), `${a} and ${b}`);
    }
    assert.equal(codeOrder("SITE", "SITE"), 0);
  });

  test("a code that runs out first comes first, so the order holds across any three codes", () => {
    assertOrder(["1", "1a", "01b"]);
    assertOrder(["A", "A1", "A01B", "B"]);
  });
});

describe("display order of one group of siblings", () => {
  type Sibling = { code: string; sortOrder?: number };
  const byCode = (sibling: Sibling) => sibling.code;

  test("all numbered: by sort order, a tie broken by code", () => {
    const group = [
      { code: "C", sortOrder: 20 },
      { code: "B", sortOrder: 10 },
      { code: "A", sortOrder: 10 },
    ];
    assert.deepEqual(displayOrder(group, byCode).map(byCode), ["A", "B", "C"]);
  });

  test("a number wins over the code", () => {
    const group = [
      { code: "A", sortOrder: 30 },
      { code: "B", sortOrder: 5 },
    ];
    assert.deepEqual(displayOrder(group, byCode).map(byCode), ["B", "A"]);
  });

  test("none numbered: by code", () => {
    const group: Sibling[] = [{ code: "SITE" }, { code: "BLDG" }, { code: "10" }, { code: "2" }];
    assert.deepEqual(displayOrder(group, byCode).map(byCode), ["2", "10", "BLDG", "SITE"]);
  });

  test("leaves the group it was given as it was", () => {
    const group: Sibling[] = [{ code: "B" }, { code: "A" }];
    displayOrder(group, byCode);
    assert.deepEqual(group.map(byCode), ["B", "A"]);
  });
});

describe("the WBS in display order", () => {
  const node = (path: string, sortOrder?: number): WbsNode => ({
    path: path.split(".") as WbsCode[],
    name: path,
    ...(sortOrder === undefined ? {} : { sortOrder }),
  });

  test("depth first: each node, then its children in display order", () => {
    const wbs = [node("SITE", 20), node("SITE.UTIL.WATER"), node("BLDG", 10), node("SITE.UTIL"), node("SITE.10"), node("SITE.2"), node("BLDG.A")];
    assert.deepEqual(
      wbsInDisplayOrder(wbs).map((n) => n.path.join(".")),
      ["BLDG", "BLDG.A", "SITE", "SITE.2", "SITE.10", "SITE.UTIL", "SITE.UTIL.WATER"],
    );
  });

  test("a node whose parent is never named still comes out", () => {
    const wbs = [node("SITE.UTIL"), node("BLDG")];
    assert.deepEqual(wbsInDisplayOrder(wbs).map((n) => n.path.join(".")), ["BLDG", "SITE.UTIL"]);
  });
});

describe("codes and their values in display order", () => {
  const value = (text: string, sortOrder?: number): CodeValueEntry => ({
    value: text as CodeValue,
    description: "",
    ...(sortOrder === undefined ? {} : { sortOrder }),
  });
  const code = (name: string, values: CodeValueEntry[] = [], sortOrder?: number): CodeDefinition => ({
    name: name as CodeType,
    scope: "project",
    secure: false,
    values,
    ...(sortOrder === undefined ? {} : { sortOrder }),
  });
  const texts = (values: readonly CodeValueEntry[]) => values.map((v) => v.value);

  test("unnumbered values stay in the order written", () => {
    assert.deepEqual(texts(valuesInDisplayOrder([value("Z"), value("A"), value("10"), value("2")])), ["Z", "A", "10", "2"]);
  });

  test("numbered values go by sort order, a tie broken by code order", () => {
    assert.deepEqual(texts(valuesInDisplayOrder([value("C", 20), value("B", 10), value("A", 10)])), ["A", "B", "C"]);
  });

  test("unnumbered codes go by name in code order; numbered ones by sort order", () => {
    assert.deepEqual(codesInDisplayOrder([code("Zone"), code("Area"), code("area")]).map((c) => c.name), ["Area", "Zone", "area"]);
    assert.deepEqual(codesInDisplayOrder([code("Area", [], 2), code("Zone", [], 1)]).map((c) => c.name), ["Zone", "Area"]);
  });

  test("each code's values come in display order too", () => {
    const [phase] = codesInDisplayOrder([code("Phase", [value("B", 20), value("A", 30)])]);
    assert.deepEqual(texts(phase!.values), ["B", "A"]);
  });
});
