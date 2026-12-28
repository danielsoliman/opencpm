import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RELATIONSHIP_TYPES, calculatedSchema } from "@opencpm/lang";
import { compareWithP6, type P6Comparison } from "../src/compare/compareWithP6.ts";
import type { P6Read, StoredDates } from "../src/read.ts";
import { checkAgainstP6, droppedByHandFrom, summary } from "../testkit/check.ts";
import { FIXTURES, P6_SCHEDULES, fixtureXml, readFixture } from "./fixtures.ts";

const fixtureFile = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");

const COUNTS: unknown = JSON.parse(fixtureFile("counts.json"));
const DROPPED = droppedByHandFrom(JSON.parse(fixtureFile("dropped.json")));

const COMPARISON: unknown = JSON.parse(fixtureFile("comparison.json"));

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

describe("AC 68 and AC 35: the P6 check", () => {
  for (const [name, read] of P6_SCHEDULES) {
    test(`${name}: with pins and dropped relationships, every other early and late date matches P6 to the minute, with the committed counts`, (t) => {
      const result = checkAgainstP6(read(), DROPPED.get(name) ?? []);
      t.diagnostic(summary(name, result));
      assert.deepEqual(result.differences, []);
      assert.deepEqual(result.counts, committedFor(name, COUNTS));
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

describe("compareWithP6 on every P6 schedule", () => {
  for (const [name, read] of P6_SCHEDULES) {
    test(`criterion 1: ${name} gives the committed results, reasons, matched dates, stale activities and unexplained ones`, () => {
      assert.deepEqual(tallyOf(read(), compareWithP6(read())), committedFor(name, COMPARISON));
    });
  }

  test("every schedule in comparison.json exists", () => {
    assert.deepEqual(Object.keys(COMPARISON as object).sort(), P6_SCHEDULES.map(([name]) => name).sort());
  });

  const P11_LATE_DATES_FROM_ONE_RELATIONSHIP = ["PH13-100", "PH13-120", "PH13-130", "PH13-140", "PH13-150", "PH13-160", "PH13-170", "PH13-180", "PH13-190"].flatMap((id) => [
    `${id} lateFinish`,
    `${id} lateStart`,
  ]);

  for (const [name, read] of P6_SCHEDULES) {
    test(`criterion 2: in ${name}, it matches the same dates as the old check${name === "p11" ? ", except the 18 late dates the old check gets by leaving out a relationship by hand" : ""}`, () => {
      const old = checkAgainstP6(read(), DROPPED.get(name) ?? []);
      const oldDifferences = new Set(old.differences.map(({ id, field }) => `${id} ${field}`));
      const matchedByOld = read()
        .schedule.activities.filter(({ id, progress }) => progress.status !== "complete" && !old.pins.has(id))
        .flatMap(({ id }) => storedDatesOf(read(), id).map((date) => `${id} ${date}`))
        .filter((date) => !oldDifferences.has(date));
      const matchedByNew = new Set(compareWithP6(read()).flatMap((comparison) => matchedDates(read(), comparison).map((date) => `${comparison.id} ${date}`)));
      assert.ok(matchedByNew.size > 0);
      assert.deepEqual([...matchedByNew].filter((date) => !matchedByOld.includes(date)), []);
      assert.deepEqual(matchedByOld.filter((date) => !matchedByNew.has(date)).sort(), name === "p11" ? P11_LATE_DATES_FROM_ONE_RELATIONSHIP : []);
    });
  }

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

  test("criterion 22: only p11 has an unexplained activity", () => {
    const withUnexplained = P6_SCHEDULES.filter(([, read]) => withResult(compareWithP6(read()), "unexplained").length > 0).map(([name]) => name);
    assert.deepEqual(withUnexplained, ["p11"]);
  });
});

describe("AC 69: the summary", () => {
  test("prints per file the matched dates, the pinned counts by cause with CPM keys, and the dropped relationships", () => {
    assert.equal(
      summary("p07", checkAgainstP6(readFixture("p07"), [])),
      [
        "p07: 2130 of 2130 P6 dates match (earlyStart 529, earlyFinish 536, lateStart 529, lateFinish 536)",
        "  pinned level-of-effort: 12 (CPM-20)",
        "  pinned as-late-as-possible: 1 (CPM-21)",
        "  pinned expected-finish: 8 (CPM-25)",
        "  pinned suspend-resume: 1 (CPM-27)",
      ].join("\n"),
    );
    assert.match(summary("p10", checkAgainstP6(readFixture("p10"), [])), /\n {2}pinned stale: 2\n {2}dropped A17549 FS A17559$/);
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
    test(`${professional} holds only remaining dates and checks every date ${cloud}, the Primavera Cloud export, checks`, () => {
      assert.doesNotMatch(fixtureXml(professional), /<(Early|Late)(Start|Finish)Date>/);
      assert.match(fixtureXml(professional), /<RemainingEarlyStartDate>/);
      const result = checkAgainstP6(readFixture(professional), []);
      assert.deepEqual(result.differences, []);
      assert.deepEqual(result.counts, checkAgainstP6(readFixture(cloud), []).counts);
    });
  }

  test("CPM-135: p18, after C01A is completed ahead of its open predecessor and F9 under Retained Logic, holds C01B behind that predecessor, and every date checks", () => {
    const read = readFixture("p18");
    assert.equal(read.schedule.project.options.outOfSequence, "retained-logic");
    assert.equal(read.schedule.activities.find((activity) => activity.id === "C01A")?.progress.status, "complete");
    assert.equal(read.activities.get("C01B")?.stored.earlyStart, "2027-01-18T08:00");
    assert.deepEqual(checkAgainstP6(read, []).differences, []);
  });
});
