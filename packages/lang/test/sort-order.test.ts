import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { calculate } from "../src/compiler/calculate.ts";
import { codesInDisplayOrder } from "../src/schema/displayOrder.ts";
import { readSchedule } from "../src/schema/readSchedule.ts";
import type { ScheduleInput } from "../src/schema/schedule.ts";
import { parse, scheduleOf, withBasics, type Files } from "./helpers/project.ts";

const diagnosticsOf = (files: Files) => parse(withBasics(files)).diagnostics.map((d) => ({ code: d.code, where: d.where }));

describe("criterion 10: WBS sort order", () => {
  test('wbs SITE "Sitework" sort-order 30 loads with sortOrder 30', () => {
    const schedule = scheduleOf(withBasics({ "a.cpm": 'wbs SITE "Sitework" sort-order 30\n' }));
    assert.deepEqual(
      schedule.wbs.map(({ path, name, sortOrder }) => ({ path, name, sortOrder })),
      [{ path: ["SITE"], name: "Sitework", sortOrder: 30 }],
    );
  });

  test("a node with no sort-order has none", () => {
    const schedule = scheduleOf(withBasics({ "a.cpm": 'wbs SITE "Sitework"\n' }));
    assert.equal("sortOrder" in schedule.wbs[0]!, false);
  });

  test("sort-order on a path-only line gives C0105, naming the line that names the node", () => {
    const { diagnostics } = parse(withBasics({ "a.cpm": 'wbs SITE "Sitework"\nwbs SITE sort-order 30\n' }));
    assert.deepEqual(
      diagnostics.map((d) => [d.code, d.where, d.message]),
      [["C0105", { file: "a.cpm", line: 2 }, "sort-order goes on the line that names SITE"]],
    );
  });

  test("a sort-order that isn't a whole number gives C0302", () => {
    for (const value of ["1.5", "ten", "", "99999999999999999999"]) {
      assert.deepEqual(diagnosticsOf({ "a.cpm": `wbs SITE "Sitework" sort-order ${value}\n` }), [{ code: "C0302", where: { file: "a.cpm", line: 1 } }], value);
    }
    assert.deepEqual(diagnosticsOf({ "a.cpm": 'wbs SITE "Sitework" sort-order 1 2\n' }), [{ code: "C0302", where: { file: "a.cpm", line: 1 } }]);
  });

  test("siblings SITE with a sort-order and BLDG without give C0516 on BLDG", () => {
    assert.deepEqual(diagnosticsOf({ "a.cpm": 'wbs SITE "Sitework" sort-order 10\nwbs BLDG "Building"\n' }), [
      { code: "C0516", where: { file: "a.cpm", line: 2 } },
    ]);
  });

  test("under a parent whose children all have a sort-order, a child without one gives C0516 on that child's line", () => {
    const files = {
      "a.cpm": 'wbs SITE "Sitework"\nwbs SITE.UTIL "Utilities" sort-order 10\nwbs SITE.PAVE "Paving" sort-order 20\n',
      "b.cpm": 'wbs SITE.FENCE "Fencing"\n',
    };
    assert.deepEqual(diagnosticsOf(files), [{ code: "C0516", where: { file: "b.cpm", line: 1 } }]);
  });

  test("unnumbered siblings SITE and BLDG named in two files load with no diagnostic", () => {
    assert.deepEqual(diagnosticsOf({ "a.cpm": 'wbs SITE "Sitework"\n', "b.cpm": 'wbs BLDG "Building"\n' }), []);
  });

  test("siblings are judged per parent: a numbered group and an unnumbered group side by side load", () => {
    assert.deepEqual(
      diagnosticsOf({ "a.cpm": 'wbs SITE "Sitework"\nwbs BLDG "Building"\nwbs SITE.UTIL "Utilities" sort-order 10\nwbs SITE.PAVE "Paving" sort-order 20\nwbs BLDG.A "A"\n' }),
      [],
    );
  });
});

describe("criterion 11: display order of the WBS, through calculate", () => {
  const calculatedOrder = (files: Files) => calculate(scheduleOf(withBasics(files))).wbs.map((rollup) => rollup.path.join("."));
  const unnumbered = (...codes: string[]) => ({ "a.cpm": codes.map((code) => `wbs ${code} "${code}"\n`).join("") });

  test("siblings C (sort-order 20), B (10) and A (10) list as A, B, C", () => {
    assert.deepEqual(calculatedOrder({ "a.cpm": 'wbs C "C" sort-order 20\nwbs B "B" sort-order 10\nwbs A "A" sort-order 10\n' }), ["A", "B", "C"]);
  });

  test("unnumbered siblings written SITE then BLDG list as BLDG, SITE, in one file or in two", () => {
    assert.deepEqual(calculatedOrder(unnumbered("SITE", "BLDG")), ["BLDG", "SITE"]);
    assert.deepEqual(calculatedOrder({ "a.cpm": 'wbs SITE "Sitework"\n', "b.cpm": 'wbs BLDG "Building"\n' }), ["BLDG", "SITE"]);
  });

  test("unnumbered siblings list in code order", () => {
    assert.deepEqual(calculatedOrder(unnumbered("10", "2", "1")), ["1", "2", "10"]);
    assert.deepEqual(calculatedOrder(unnumbered("A10", "A2")), ["A2", "A10"]);
    assert.deepEqual(calculatedOrder(unnumbered("1", "01")), ["01", "1"]);
    assert.deepEqual(calculatedOrder(unnumbered("area", "Zone")), ["Zone", "area"]);
    const short = "9".repeat(24);
    const long = `1${"0".repeat(24)}`;
    assert.deepEqual(calculatedOrder(unnumbered(long, short)), [short, long]);
  });

  test("depth first: each node, then its children", () => {
    const files = { "a.cpm": 'wbs SITE "Sitework" sort-order 20\nwbs BLDG "Building" sort-order 10\nwbs SITE.UTIL "Utilities"\nwbs BLDG.B "B"\nwbs BLDG.A "A"\n' };
    assert.deepEqual(calculatedOrder(files), ["BLDG", "BLDG.A", "BLDG.B", "SITE", "SITE.UTIL"]);
  });
});

describe("criterion 11: display order of codes and their values", () => {
  const codesOf = (codes: ScheduleInput["codes"]) => {
    const { schedule } = readSchedule({ ...scheduleOf(withBasics({})), codes });
    assert.ok(schedule);
    return codesInDisplayOrder(schedule.codes);
  };

  test("unnumbered values written Z then A list as Z, A", () => {
    const [area] = codesOf([{ name: "Area", values: [{ value: "Z" }, { value: "A" }] }]);
    assert.deepEqual(area?.values.map((v) => v.value), ["Z", "A"]);
  });

  test("unnumbered codes Zone and Area list as Area, Zone", () => {
    assert.deepEqual(codesOf([{ name: "Zone" }, { name: "Area" }]).map((c) => c.name), ["Area", "Zone"]);
  });

  test("numbered values C (20), B (10) and A (10) list as A, B, C", () => {
    const [area] = codesOf([{ name: "Area", values: [{ value: "C", sortOrder: 20 }, { value: "B", sortOrder: 10 }, { value: "A", sortOrder: 10 }] }]);
    assert.deepEqual(area?.values.map((v) => v.value), ["A", "B", "C"]);
  });
});
