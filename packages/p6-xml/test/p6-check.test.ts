import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RELATIONSHIP_TYPES, calculatedSchema, expectedFinishOf } from "@opencpm/lang";
import { compareWithP6, type P6Comparison } from "../src/compare/compareWithP6.ts";
import type { P6Read, StoredDates } from "../src/read.ts";
import { calculate } from "../../lang/test/helpers/calculate.ts";
import { LEFT_OUT, MATCHED_DATES, REAL_EXPORTS, TALLIED, TOTAL_MATCHED } from "../testkit/matchedDates.ts";
import { P6_SCHEDULES, fixtureXml, readFixture } from "./fixtures.ts";
import { withStored, type P6Records } from "./p6Dates.ts";

const COMPARISON: unknown = JSON.parse(readFileSync(new URL("../fixtures/comparison.json", import.meta.url), "utf8"));

const committedFor = (name: string, committed: unknown) => (typeof committed === "object" && committed !== null ? Object.entries(committed).find(([key]) => key === name)?.[1] : undefined);

const DATES = ["earlyStart", "earlyFinish", "lateStart", "lateFinish"] as const satisfies readonly (keyof StoredDates)[];

const storedDatesOf = (read: P6Read, id: string) => DATES.filter((date) => read.activities.get(id)?.stored[date] !== undefined);

function matchedDates(read: P6Read, comparison: P6Comparison): (typeof DATES)[number][] {
  switch (comparison.result) {
    case "matches":
      return storedDatesOf(read, comparison.id);
    case "unexplained":
    case "thrown-off":
      return storedDatesOf(read, comparison.id).filter((date) => !comparison.differences.some((difference) => difference.date === date));
    case "stale":
    case "not-compared":
      return [];
  }
}

function reasonIn({ reason }: Extract<P6Comparison, { result: "not-compared" }>): string {
  switch (reason.kind) {
    case "complete":
    case "no-p6-dates":
    case "linked-level-of-effort":
    case "logic-past-expected-finish":
      return reason.kind;
    case "not-calculated":
      return reason.code;
    case "import-limitation":
      return reason.limitation;
  }
}

function tally(names: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const name of names) counts[name] = (counts[name] ?? 0) + 1;
  return counts;
}

const withResult = <Result extends P6Comparison["result"]>(comparisons: readonly P6Comparison[], result: Result) =>
  comparisons.filter((comparison): comparison is Extract<P6Comparison, { result: Result }> => comparison.result === result);

function tallyOf(read: P6Read, comparisons: readonly P6Comparison[]) {
  return {
    results: tally(comparisons.map(({ result }) => result)),
    notCompared: tally(withResult(comparisons, "not-compared").map(reasonIn)),
    matchedDates: tally(comparisons.flatMap((comparison) => matchedDates(read, comparison))),
    stale: withResult(comparisons, "stale").map(({ id, conflicts }) => ({ id, conflicts })),
    unexplained: withResult(comparisons, "unexplained").map(({ id, differences, throwsOff }) => ({ id, differences, throwsOff })),
  };
}

describe("AC 35: the calculated JSON of every P6 schedule", () => {
  for (const [name, read] of P6_SCHEDULES) {
    test(`${name} fits calculatedSchema`, () => {
      assert.ok(calculatedSchema.safeParse(calculate(read().schedule)).success);
    });
  }
});

describe("compareWithP6 on every P6 schedule", () => {
  for (const [name, read] of P6_SCHEDULES) {
    test(`criterion 1: ${name} gives the committed results, reasons, matched dates, stale activities and unexplained ones`, () => {
      assert.deepEqual(tallyOf(read(), compareWithP6(read())), committedFor(name, COMPARISON));
    });
  }

  test("every schedule in comparison.json exists", () => {
    assert.deepEqual(Object.keys(COMPARISON as object).sort(), P6_SCHEDULES.map(([name]) => name).sort());
  });

  test("criterion 3: p10's two added relationships are named on their successors", () => {
    const stale = new Map(withResult(compareWithP6(readFixture("p10")), "stale").map(({ id, conflicts }) => [String(id), conflicts]));
    assert.deepEqual(stale.get("A17559"), [{ kind: "relationship", predecessor: "A17549", type: "FS" }]);
    assert.deepEqual(stale.get("A17569"), [{ kind: "relationship", predecessor: "A17559", type: "FS" }]);
  });

  test("criterion 4: p11's one unexplained activity throws off the eight before it", () => {
    const unexplained = withResult(compareWithP6(readFixture("p11")), "unexplained");
    assert.deepEqual(unexplained.map(({ id, throwsOff }) => ({ id, throwsOff })), [
      { id: "PH13-190", throwsOff: ["PH13-100", "PH13-120", "PH13-130", "PH13-140", "PH13-150", "PH13-160", "PH13-170", "PH13-180"] },
    ]);
  });

  describe("AC 18: levels of effort in the real exports", () => {
    const levelsOfEffortIn = (read: P6Read) => new Set<string>(read.schedule.activities.filter(({ kind }) => kind === "level-of-effort").map(({ id }) => id));

    test("all 63 open ones match, 58 of them in the exports that are tallied", () => {
      const open = REAL_EXPORTS.flatMap((name) => {
        const read = readFixture(name);
        const ids = levelsOfEffortIn(read);
        const complete = (comparison: P6Comparison) => comparison.result === "not-compared" && comparison.reason.kind === "complete";
        return compareWithP6(read).filter((comparison) => ids.has(comparison.id) && !complete(comparison)).map(({ result }) => ({ name, result }));
      });
      assert.deepEqual(tally(open.map(({ result }) => result)), { matches: 63 });
      assert.equal(open.filter(({ name }) => name !== LEFT_OUT).length, 58);
    });

    test("with P6's dates on every one of them wrong, no other activity's result changes", () => {
      for (const name of REAL_EXPORTS) {
        const read = readFixture(name);
        const ids = levelsOfEffortIn(read);
        const FIRST_AND_LAST = { earlyStart: "1999-01-04T08:00", earlyFinish: "2099-01-02T17:00", lateStart: "1999-01-04T08:00", lateFinish: "2099-01-02T17:00" };
        const wrong = [...ids].reduce((records, id) => withStored(records, id, FIRST_AND_LAST), new Map([...read.activities].map(([id, { limitations, stored, durations }]) => [String(id), { limitations: [...limitations], stored, durations }])) as P6Records);
        const others = (comparisons: readonly P6Comparison[]) => comparisons.filter(({ id }) => !ids.has(id));
        const comparisons = compareWithP6({ schedule: read.schedule, activities: wrong });
        assert.deepEqual(others(comparisons), others(compareWithP6(read)), name);
        assert.ok(withResult(comparisons, "unexplained").every(({ id, throwsOff }) => !ids.has(id) || throwsOff.length === 0));
      }
    });
  });

  test("CPM-25: all 58 open activities with an expected finish match, 57 of them in the exports that are tallied", () => {
    const withExpectedFinish = P6_SCHEDULES.flatMap(([name, read]) => {
      const ids = new Set(read().schedule.activities.filter((activity) => expectedFinishOf(activity) !== undefined).map(({ id }) => id));
      return compareWithP6(read()).filter(({ id }) => ids.has(id)).map(({ result }) => ({ name, result }));
    });
    assert.deepEqual(tally(withExpectedFinish.map(({ result }) => result)), { matches: 58 });
    assert.equal(withExpectedFinish.filter(({ name }) => TALLIED.some((tallied) => tallied === name)).length, 57);
  });

  test(`criterion 22: only ${LEFT_OUT}, the export left out of the tally, has an unexplained activity`, () => {
    const withUnexplained = P6_SCHEDULES.filter(([, read]) => withResult(compareWithP6(read()), "unexplained").length > 0).map(([name]) => name);
    assert.deepEqual(withUnexplained, [LEFT_OUT]);
  });

  test("criterion 21: 12 of the 13 real exports are tallied, with 41,060 matched dates", () => {
    assert.deepEqual([REAL_EXPORTS.length, TALLIED.length], [13, 12]);
    assert.deepEqual(MATCHED_DATES, { earlyStart: 10_256, earlyFinish: 10_274, lateStart: 10_256, lateFinish: 10_274 });
    assert.equal(TOTAL_MATCHED, 41_060);
  });
});

describe("AC 12: the out-of-sequence test schedule", () => {
  const exports = [
    ["p14", "progress-override"],
    ["p15", "retained-logic"],
  ] as const;
  for (const [name, outOfSequence] of exports) {
    test(`${name}, set to ${outOfSequence}, holds a relationship into a started activity of every type, each with a zero, a positive and a negative lag`, () => {
      const { schedule } = readFixture(name);
      assert.equal(schedule.project.options.outOfSequence, outOfSequence);
      const intoStarted = schedule.activities
        .filter((activity) => activity.progress.status === "in-progress")
        .flatMap((activity) => activity.predecessors.map((link) => `${link.type} ${Math.sign(link.lag) || 0}`));
      assert.deepEqual([...new Set(intoStarted)].sort(), RELATIONSHIP_TYPES.flatMap((type) => [-1, 0, 1].map((sign) => `${type} ${sign}`)).sort());
    });
  }
});

describe("the out-of-sequence test schedule as P6 Professional 23.12 exported it", () => {
  const exports = [
    ["p16", "p14"],
    ["p17", "p15"],
  ] as const;
  for (const [professional, cloud] of exports) {
    test(`${professional} holds only remaining dates and matches every date ${cloud}, the Primavera Cloud export, matches`, () => {
      assert.doesNotMatch(fixtureXml(professional), /<(Early|Late)(Start|Finish)Date>/);
      assert.match(fixtureXml(professional), /<RemainingEarlyStartDate>/);
      const tallied = (name: string) => tallyOf(readFixture(name), compareWithP6(readFixture(name)));
      assert.deepEqual(tallied(professional).results, { matches: 35 });
      assert.deepEqual(tallied(professional), tallied(cloud));
    });
  }

  test("CPM-135: p18, after C01A is completed ahead of its open predecessor and F9 under Retained Logic, holds C01B behind that predecessor, and every date matches", () => {
    const read = readFixture("p18");
    assert.equal(read.schedule.project.options.outOfSequence, "retained-logic");
    assert.equal(read.schedule.activities.find((activity) => activity.id === "C01A")?.progress.status, "complete");
    assert.equal(read.activities.get("C01B")?.stored.earlyStart, "2027-01-18T08:00");
    assert.deepEqual(
      compareWithP6(read).filter(({ result }) => result !== "matches"),
      [{ id: "C01A", result: "not-compared", reason: { kind: "complete" } }],
    );
  });
});
