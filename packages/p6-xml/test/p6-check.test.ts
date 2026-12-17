import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calculatedSchema } from "@opencpm/lang";
import { checkFixture, droppedByHandFrom, summary } from "../src/check.ts";
import { FIXTURES, P6_SCHEDULES, readFixture } from "./fixtures.ts";

const fixtureFile = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");

const COUNTS: unknown = JSON.parse(fixtureFile("counts.json"));
const DROPPED = droppedByHandFrom(JSON.parse(fixtureFile("dropped.json")));

const committedCounts = (name: string) => (typeof COUNTS === "object" && COUNTS !== null ? Object.entries(COUNTS).find(([key]) => key === name)?.[1] : undefined);

describe("AC 68 and AC 35: the P6 check", () => {
  for (const [name, read] of P6_SCHEDULES) {
    test(`${name}: with pins and dropped relationships, every other early and late date matches P6 to the minute, with the committed counts`, (t) => {
      const result = checkFixture(read(), DROPPED.get(name) ?? []);
      t.diagnostic(summary(name, result));
      assert.deepEqual(result.differences, []);
      assert.deepEqual(result.counts, committedCounts(name));
      assert.ok(calculatedSchema.safeParse(result.calculated).success, "AC 35: the calculated JSON matches calculatedSchema");
    });
  }

  test("every fixture named in dropped.json exists", () => {
    assert.deepEqual([...DROPPED.keys()].filter((name) => !FIXTURES.includes(name)), []);
  });

  test("a dropped.json entry without a reason is refused", () => {
    assert.throws(() => droppedByHandFrom({ p01: [{ predecessor: "A", successor: "B", type: "FS" }] }), /reason/);
    assert.throws(() => droppedByHandFrom({ p01: [{ predecessor: "A", successor: "B", type: "XX", reason: "why" }] }), /relationship type/);
  });
});

describe("AC 69: the summary", () => {
  test("prints per file the matched dates, the pinned counts by cause with CPM keys, and the dropped relationships", () => {
    assert.equal(
      summary("p07", checkFixture(readFixture("p07"), [])),
      [
        "p07: 2130 of 2130 P6 dates match (earlyStart 529, earlyFinish 536, lateStart 529, lateFinish 536)",
        "  pinned level-of-effort: 12 (CPM-20)",
        "  pinned as-late-as-possible: 1 (CPM-21)",
        "  pinned expected-finish: 8 (CPM-25)",
        "  pinned suspend-resume: 1 (CPM-27)",
      ].join("\n"),
    );
    assert.match(summary("p10", checkFixture(readFixture("p10"), [])), /\n {2}pinned stale: 2\n {2}dropped A17549 FS A17559$/);
  });
});
