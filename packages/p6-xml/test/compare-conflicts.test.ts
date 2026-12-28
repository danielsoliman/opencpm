import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { localDateTimeSchema, RELATIONSHIP_TYPES, type Predecessor, type Schedule } from "@opencpm/lang";
import { compareWithP6, type P6Comparison } from "../src/compare/compareWithP6.ts";
import type { RecordedLimitation } from "../src/read.ts";
import { ANSWERED_BY_PRIMAVERA_CLOUD, readFixture } from "./fixtures.ts";
import {
  edited,
  frozen,
  madeUp,
  p6Dates,
  resultOf,
  resultsOf,
  withConstraint,
  withDataDate,
  withDuration,
  withoutConstraint,
  withPredecessor,
  withRecord,
  withRemaining,
  type P6Records,
} from "./p6Dates.ts";

const compared = (schedule: Schedule, records: P6Records) => compareWithP6({ schedule, activities: records });
const conflictsOf = (comparisons: readonly P6Comparison[], id: string) => resultOf(comparisons, id, "stale").conflicts;

function onlyStale(comparisons: readonly P6Comparison[], id: string, conflicts: readonly unknown[]) {
  assert.deepEqual(conflictsOf(comparisons, id), conflicts);
  assert.deepEqual(
    comparisons.filter((comparison) => comparison.id !== id && comparison.result !== "matches" && !(comparison.result === "not-compared" && comparison.reason.kind === "complete")),
    [],
  );
}

const withStored = (records: P6Records, id: string, dates: Record<string, string>): P6Records =>
  withRecord(records, id, { stored: { ...records.get(id)!.stored, ...Object.fromEntries(Object.entries(dates).map(([name, at]) => [name, localDateTimeSchema.parse(at)])) } });

const CHAIN = `P "p" 1d\n\nA "a" 5d\n    preds P FS\n\nB "b" 2d\n    preds A FS\n\nZ "z" 20d\n    preds P FS\n`;

describe("criterion 5: a changed duration", () => {
  const FIVE_TO_TEN = { kind: "duration", scheduleMinutes: 4800, p6Minutes: 2400 };

  test("5 days to 10 is stale, and every other activity matches", () => {
    const schedule = madeUp(CHAIN);
    onlyStale(compared(withDuration(schedule, "A", 10), p6Dates(schedule)), "A", [FIVE_TO_TEN]);
  });

  test("10 days to 5 is stale too", () => {
    const schedule = madeUp(CHAIN.replace("5d", "10d"));
    onlyStale(compared(withDuration(schedule, "A", 5), p6Dates(schedule)), "A", [{ kind: "duration", scheduleMinutes: 2400, p6Minutes: 4800 }]);
  });

  test("the same when P6 already moved the early finish to 10 days", () => {
    const schedule = madeUp(CHAIN);
    const records = p6Dates(schedule);
    assert.deepEqual(records.get("A")?.stored.earlyFinish, "2027-01-18T17:00");
    onlyStale(compared(withDuration(schedule, "A", 10), withStored(records, "A", { earlyFinish: "2027-01-25T17:00" })), "A", [FIVE_TO_TEN]);
  });

  for (const earlyFinish of ["2027-01-18T17:00", "2027-01-25T17:00"]) {
    test(`the same on an As Late As Possible activity, with an early finish of ${earlyFinish}`, () => {
      const schedule = madeUp(CHAIN.replace("preds P FS\n\nB", "preds P FS\n    constraint as-late-as-possible\n\nB"));
      onlyStale(compared(withDuration(schedule, "A", 10), withStored(p6Dates(schedule), "A", { earlyFinish })), "A", [FIVE_TO_TEN]);
    });
  }

  test("a changed remaining duration on an activity in progress", () => {
    const schedule = madeUp(CHAIN.replace('P "p" 1d', 'P "p" 5d\n    progress started 2027-01-05 remaining 2d'));
    onlyStale(compared(withRemaining(schedule, "P", 3), p6Dates(schedule)), "P", [{ kind: "duration", scheduleMinutes: 1440, p6Minutes: 960 }]);
  });

  test("C10B in p15 with 1 more day remaining, whether P6 moved its early finish or not, has a duration conflict and no relationship conflict", () => {
    const { schedule, activities } = readFixture("p15");
    const inP6 = schedule.activities.find(({ id }) => id === "C10B");
    assert.ok(inP6?.kind === "activity" && inP6.progress.status === "in-progress" && inP6.progress.remaining !== undefined);
    const p6Minutes = inP6.progress.remaining;
    const longer = withRemaining(schedule, "C10B", p6Minutes / 480 + 1);
    for (const records of [activities as P6Records, withStored(activities as P6Records, "C10B", { earlyFinish: "2027-01-18T17:00" })]) {
      onlyStale(compared(longer, records), "C10B", [{ kind: "duration", scheduleMinutes: p6Minutes + 480, p6Minutes }]);
    }
  });
});

const relationship = (predecessor: string, type: Predecessor["type"]) => ({ kind: "relationship", predecessor, type });

describe("criterion 6: a relationship P6's dates don't allow", () => {
  const APART = `A "a" 5d\n\nB "b" 2d\n    constraint start-on 2027-01-12\n\nZ "z" 40d\n`;
  const LAG_DAYS = { FS: 0, SS: 3, FF: 3, SF: 6 } as const;

  for (const type of RELATIONSHIP_TYPES) {
    test(`${type}, added, is stale on the successor, and every other activity matches`, () => {
      const schedule = madeUp(APART);
      onlyStale(compared(withPredecessor(schedule, "B", "A", type, LAG_DAYS[type]), p6Dates(schedule)), "B", [relationship("A", type)]);
    });
  }

  test("one that shows only in the late dates, after an activity whose own constraint fits", () => {
    const schedule = madeUp(`A "a" 1d\n    constraint finish-on-or-before 2027-02-26\n\nB "b" 1d\n    constraint start-on-or-after 2027-01-20\n\nC "c" 1d\n    preds B FS\n    constraint finish-on-or-before 2027-01-22\n\nZ "z" 40d\n`);
    const records = p6Dates(schedule);
    assert.ok(records.get("A")!.stored.earlyFinish! < records.get("B")!.stored.earlyStart!);
    assert.ok(records.get("A")!.stored.lateFinish! > records.get("B")!.stored.lateStart!);
    onlyStale(compared(withPredecessor(schedule, "B", "A", "FS"), records), "B", [relationship("A", "FS")]);
  });

  test("one that breaks both early and late dates is reported once", () => {
    const schedule = madeUp(`A "a" 5d\n\nB "b" 2d\n    constraint finish-on-or-before 2027-01-13\n\nZ "z" 40d\n`);
    const records = p6Dates(schedule);
    assert.ok(records.get("A")!.stored.earlyFinish! > records.get("B")!.stored.earlyStart!);
    assert.ok(records.get("A")!.stored.lateFinish! > records.get("B")!.stored.lateStart!);
    onlyStale(compared(withPredecessor(schedule, "B", "A", "FS"), records), "B", [relationship("A", "FS")]);
  });

  test("into an activity in progress: stale in p15, under Retained Logic, and ignored in p14, under Progress Override", () => {
    const [retained, override] = [readFixture("p15"), readFixture("p14")].map(({ schedule, activities }) =>
      compareWithP6({ schedule: withPredecessor(schedule, "C14B", "C02A", "FS"), activities }),
    );
    onlyStale(retained!, "C14B", [relationship("C02A", "FS")]);
    assert.ok(override!.every(({ result }) => result === "matches"));
  });

  test("C02B SS into C13A in p15, where no lag fits, is left out", () => {
    const { schedule, activities } = readFixture("p15");
    onlyStale(compareWithP6({ schedule: withPredecessor(schedule, "C13A", "C02B", "SS"), activities }), "C13A", [relationship("C02B", "SS")]);
  });

  test("into an activity held to P6's dates, only its predecessor's late dates count", () => {
    const schedule = madeUp(`A "a" 1d\n\nH "h" 1d\n\nZ "z" 40d\n    preds H FS\n`);
    const records = withRecord(p6Dates(schedule), "H", { limitations: ["resource-dependent"] });
    const comparisons = compared(withPredecessor(schedule, "H", "A", "FS", 2), records);
    assert.deepEqual(conflictsOf(comparisons, "H"), [relationship("A", "FS")]);
    assert.deepEqual(resultsOf(comparisons), { A: "matches", H: "stale", Z: "matches" });
  });

  for (const limitation of ["resource-dependent", "suspend-resume"] as const) {
    test(`the early finish of a ${limitation} activity doesn't test its successors, and its early start does`, () => {
      const schedule = madeUp(`R "r" 2d\n\nF "f" 1d\n    preds R FS\n\nG "g" 1d\n    preds R FF\n\nS "s" 1d\n    preds R SS\n\nZ "z" 40d\n`);
      const records = withRecord(p6Dates(schedule), "R", { limitations: [limitation] });
      const finishMoved = withStored(records, "R", { earlyFinish: "2027-01-20T17:00" });
      assert.ok(compared(schedule, finishMoved).every(({ result }) => result !== "stale"));
      const startMoved = withStored(records, "R", { earlyStart: "2027-01-12T08:00" });
      assert.deepEqual(conflictsOf(compared(schedule, startMoved), "S"), [relationship("R", "SS")]);
    });
  }

  test("the early finish of an expected finish activity does test its successors", () => {
    const schedule = madeUp(`R "r" 2d\n\nF "f" 1d\n    preds R FS\n\nZ "z" 40d\n`);
    const records = withRecord(p6Dates(schedule), "R", { limitations: ["expected-finish"] });
    assert.deepEqual(conflictsOf(compared(schedule, withStored(records, "R", { earlyFinish: "2027-01-20T17:00" })), "F"), [relationship("R", "FS")]);
  });
});

describe("how close P6's date has to be to the limit", () => {
  const schedule = madeUp(`M "m" milestone start\n\nB "b" 1d\n\nZ "z" 40d\n`);
  const at = "2027-01-12T08:00";

  test("17:00 against a limit of 08:00 the next workday is too early, for a stored start and a stored finish", () => {
    const records = withStored(withStored(p6Dates(schedule), "M", { earlyStart: "2027-01-11T17:00", earlyFinish: "2027-01-11T17:00" }), "B", { earlyStart: "2027-01-11T08:00", earlyFinish: "2027-01-11T17:00" });
    assert.deepEqual(conflictsOf(compared(withConstraint(schedule, "M", "start-on-or-after", at), records), "M"), [{ kind: "constraint", constraint: { kind: "start-on-or-after", at } }]);
    const finishLimit = withPredecessor(madeUp(`M "m" milestone start\n    constraint start-on-or-after 2027-01-12\n\nB "b" 1d\n\nZ "z" 40d\n`), "B", "M", "FF");
    assert.deepEqual(conflictsOf(compared(finishLimit, withStored(records, "M", { earlyStart: at, earlyFinish: at })), "B"), [relationship("M", "FF")]);
  });

  const moved = withStored(p6Dates(schedule), "B", { earlyFinish: "2027-01-13T17:00" });
  const longer = withDuration(schedule, "B", 3);
  const DURATION = { kind: "duration", scheduleMinutes: 1440, p6Minutes: 480 };

  test("a finish worked out from P6's duration may be at 17:00 against 08:00 the next workday, and no earlier", () => {
    const pushedTo = (day: string) => {
      const start = `${day}T08:00`;
      const pushed = withPredecessor(withConstraint(longer, "M", "start-on-or-after", start), "B", "M", "FF");
      return conflictsOf(compared(pushed, withStored(moved, "M", { earlyStart: start, earlyFinish: start })), "B");
    };
    assert.deepEqual(pushedTo("2027-01-12"), [DURATION]);
    assert.deepEqual(pushedTo("2027-01-13"), [DURATION, relationship("M", "FF")]);
  });

  test("a start at 17:00 is still too early on an activity whose finish was worked out", () => {
    const records = withStored(moved, "B", { earlyStart: "2027-01-11T17:00" });
    const constraint = { kind: "start-on-or-after", at } as const;
    assert.deepEqual(conflictsOf(compared(withConstraint(longer, "B", constraint.kind, at), records), "B"), [DURATION, { kind: "constraint", constraint }]);
  });

  test("an early finish that spans P6's duration is kept as P6 stored it", () => {
    const activities = (start: string) => `A "a" 5d\n    constraint as-late-as-possible\n\nB "b" 1d\n    preds A FS+10h\n${start}\nZ "z" 40d\n`;
    const options = "lag-calendar 24-hour";
    const records = p6Dates(madeUp(activities("    constraint start-on-or-after 2027-01-19\n"), { options }));
    const comparisons = compared(withDuration(madeUp(activities(""), { options }), "A", 10), withStored(records, "A", { earlyFinish: "2027-01-18T08:00" }));
    onlyStale(comparisons, "A", [{ kind: "duration", scheduleMinutes: 4800, p6Minutes: 2400 }]);
  });
});

describe("criterion 7: one edit blames one activity", () => {
  const chain = `A "a" 1d\n\nB "b" 1d\n    preds A FS\n\nC "c" 1d\n    preds B FS+2d\n\nD "d" 1d\n    preds C FS\n`;

  test("a longer lag that sets early dates", () => {
    const schedule = madeUp(`${chain}\nZ "z" 40d\n`);
    onlyStale(compared(withPredecessor(schedule, "C", "B", "FS", 3), p6Dates(schedule)), "C", [relationship("B", "FS")]);
  });

  test("a lag mistyped 5,000 days longer", () => {
    const schedule = madeUp(`${chain}\nZ "z" 40d\n`);
    onlyStale(compared(withPredecessor(schedule, "C", "B", "FS", 5000), p6Dates(schedule)), "C", [relationship("B", "FS")]);
  });

  test("a longer lag that sets late dates", () => {
    const schedule = withConstraint(withConstraint(madeUp(`${chain}\nZ "z" 40d\n`), "C", "start-on-or-after", "2027-01-20T08:00"), "D", "finish-on-or-before", "2027-01-22T17:00");
    onlyStale(compared(withPredecessor(schedule, "C", "B", "FS", 4), p6Dates(schedule)), "C", [relationship("B", "FS")]);
  });

  test("a Start On or After moved later", () => {
    const schedule = withConstraint(madeUp(`${chain}\nZ "z" 40d\n`), "B", "start-on-or-after", "2027-01-13T08:00");
    const at = "2027-01-15T08:00";
    onlyStale(compared(withConstraint(schedule, "B", "start-on-or-after", at), p6Dates(schedule)), "B", [{ kind: "constraint", constraint: { kind: "start-on-or-after", at } }]);
  });

  test("a Finish On or Before moved earlier", () => {
    const schedule = withConstraint(madeUp(`${chain}\nZ "z" 40d\n`), "C", "finish-on-or-before", "2027-01-20T17:00");
    const at = "2027-01-18T17:00";
    onlyStale(compared(withConstraint(schedule, "C", "finish-on-or-before", at), p6Dates(schedule)), "C", [{ kind: "constraint", constraint: { kind: "finish-on-or-before", at } }]);
  });

  test("a finish constraint later than P6's early finish isn't a conflict once the activity has started", () => {
    const schedule = madeUp(`S "s" 5d\n    progress started 2027-01-05 remaining 3d\n\nZ "z" 40d\n`);
    for (const kind of ["finish-on", "finish-on-or-after"] as const) {
      const constrained = withConstraint(schedule, "S", kind, "2027-01-20T17:00");
      const lateDates: Record<string, string> = kind === "finish-on" ? { lateStart: "2027-01-18T08:00", lateFinish: "2027-01-20T17:00" } : {};
      assert.deepEqual(resultsOf(compared(constrained, withStored(p6Dates(schedule), "S", lateDates))), { S: "matches", Z: "matches" }, kind);
    }
  });

  test("a constraint that breaks both early and late dates is reported once", () => {
    const schedule = withConstraint(madeUp(`${chain}\nZ "z" 40d\n`), "B", "start-on", "2027-01-13T08:00");
    const later = compared(withConstraint(schedule, "B", "start-on", "2027-01-18T08:00"), p6Dates(schedule));
    onlyStale(later, "B", [{ kind: "constraint", constraint: { kind: "start-on", at: "2027-01-18T08:00" } }]);
  });

  for (const name of ["used-up-lag", "carried-lag"]) {
    test(`the data date moved one day later in ${name} gives data date conflicts and nothing unexplained`, () => {
      const schedule = ANSWERED_BY_PRIMAVERA_CLOUD.find((answered) => answered.name === name)!.schedule();
      const { dataDate } = schedule.project;
      const dayAfter = new Date(`${dataDate}Z`);
      dayAfter.setUTCDate(dayAfter.getUTCDate() + 1);
      const comparisons = compared(withDataDate(schedule, dayAfter.toISOString().slice(0, 16)), p6Dates(schedule));
      const stale = comparisons.flatMap((comparison) => (comparison.result === "stale" ? comparison.conflicts : []));
      assert.ok(stale.length > 0);
      assert.deepEqual([...new Set(stale.map(({ kind }) => kind))], ["data-date"]);
      assert.deepEqual(comparisons.filter(({ result }) => result === "unexplained" || result === "thrown-off"), []);
    });
  }

  test("the data date moved later marks only the activities P6 starts before it", () => {
    const schedule = madeUp(`${chain}\nZ "z" 40d\n`);
    const comparisons = compared(withDataDate(schedule, "2027-01-12T08:00"), p6Dates(schedule));
    assert.deepEqual(resultsOf(comparisons), { A: "stale", B: "matches", C: "matches", D: "matches", Z: "stale" });
    assert.deepEqual(conflictsOf(comparisons, "A"), [{ kind: "data-date" }]);
  });
});

describe("criterion 10: when more than one result fits, the first one listed wins", () => {
  const ONE = `A "a" 5d\n\nB "b" 1d\n    preds A FS\n\nZ "z" 40d\n`;
  const reasonOf = (comparisons: readonly P6Comparison[], id: string) => resultOf(comparisons, id, "not-compared").reason;
  const limited = (records: P6Records, id: string, ...limitations: RecordedLimitation[]) => withRecord(records, id, { limitations });
  const outOfRange = (schedule: Schedule): Schedule => ({ ...schedule, project: { ...schedule.project, finishBy: localDateTimeSchema.parse("0000-01-02T08:00") } });
  const C0803 = { kind: "not-calculated", code: "C0803" };

  test("complete, over nothing can be calculated", () => {
    const activities = `A "a" 1d\n    progress complete 2027-01-04 2027-01-05\n\nB "b" 1d\n`;
    assert.deepEqual(reasonOf(compared(madeUp(activities, { outOfSequence: "actual-dates" }), p6Dates(madeUp(activities))), "A"), { kind: "complete" });
  });

  test("nothing can be calculated, over stale", () => {
    const stale = withDuration(madeUp(ONE, { outOfSequence: "actual-dates" }), "A", 10);
    assert.deepEqual(reasonOf(compared(stale, p6Dates(madeUp(ONE))), "A"), { kind: "not-calculated", code: "C0915" });
  });

  test("stale, over dates outside the years 0000 to 9999, which every other open activity gets", () => {
    const schedule = madeUp(ONE);
    const comparisons = compared(outOfRange(withDuration(schedule, "A", 10)), p6Dates(schedule));
    assert.equal(resultOf(comparisons, "A", "stale").conflicts.length, 1);
    for (const id of ["B", "Z"]) assert.deepEqual(reasonOf(comparisons, id), C0803);
  });

  test("dates outside the years 0000 to 9999, over level of effort and every other reason", () => {
    const schedule = madeUp(`${ONE}\nL "l" level-of-effort\n    preds A SS\n\nM "m" 1d\n    constraint as-late-as-possible\n`);
    const records = withRecord(limited(p6Dates(schedule), "B", "resource-dependent"), "Z", { stored: {} });
    const comparisons = compared(outOfRange(schedule), records);
    for (const { id } of comparisons) assert.deepEqual(reasonOf(comparisons, id), C0803);
  });

  const LATER_REASONS = [
    ["level of effort, over As Late As Possible", `L "l" level-of-effort\n    constraint as-late-as-possible\n`, [], { kind: "not-calculated", code: "C0910" }],
    ["As Late As Possible, over Resource Dependent", `L "l" 1d\n    constraint as-late-as-possible\n`, ["resource-dependent"], { kind: "not-calculated", code: "C0911" }],
    ["Resource Dependent, over Expected Finish", `L "l" 1d\n`, ["expected-finish", "resource-dependent"], { kind: "import-limitation", limitation: "resource-dependent", issue: "CPM-26" }],
    ["Expected Finish, over suspend and resume", `L "l" 1d\n`, ["suspend-resume", "expected-finish"], { kind: "import-limitation", limitation: "expected-finish", issue: "CPM-25" }],
  ] as const;
  for (const [name, activity, limitations, reason] of LATER_REASONS) {
    test(name, () => {
      const schedule = madeUp(`${ONE}\n${activity}`);
      assert.deepEqual(reasonOf(compared(schedule, limited(p6Dates(schedule), "L", ...limitations)), "L"), reason);
    });
  }

  test("suspend and resume, over no P6 dates", () => {
    const schedule = madeUp(ONE);
    const comparisons = compared(schedule, withRecord(p6Dates(schedule), "B", { limitations: ["suspend-resume"], stored: {} }));
    assert.deepEqual(reasonOf(comparisons, "B"), { kind: "import-limitation", limitation: "suspend-resume", issue: "CPM-27" });
  });

  test("no P6 dates, over a date that differs", () => {
    const schedule = madeUp(ONE);
    assert.deepEqual(reasonOf(compared(schedule, withRecord(p6Dates(schedule), "B", { stored: { earlyStart: localDateTimeSchema.parse("2027-02-01T08:00") } })), "B"), { kind: "no-p6-dates" });
  });

  test("stale, over As Late As Possible and over Expected Finish", () => {
    const schedule = madeUp(ONE.replace('A "a" 5d\n', 'A "a" 5d\n    constraint as-late-as-possible\n'));
    const records = p6Dates(schedule);
    assert.equal(resultOf(compared(withDuration(schedule, "A", 10), records), "A", "stale").conflicts.length, 1);
    assert.equal(resultOf(compared(withDuration(schedule, "B", 10), limited(records, "B", "expected-finish")), "B", "stale").conflicts.length, 1);
  });
});

describe("an activity that is both stale and held", () => {
  const schedule = madeUp(`A "a" 1d\n    constraint start-on-or-after 2027-01-13\n\nH "h" 5d\n    preds A FS\n\nC "c" 1d\n    preds H FS\n`, { finishBy: "2027-02-26" });
  const edits = withoutConstraint(withDuration(schedule, "H", 10), "A");
  const withLimitations = (...limitations: RecordedLimitation[]) => compared(edits, withRecord(p6Dates(schedule), "H", { limitations }));

  test("one held only for Expected Finish is calculated with P6's duration, so the search looks through it", () => {
    const comparisons = withLimitations("expected-finish");
    assert.deepEqual(resultsOf(comparisons), { A: "unexplained", C: "thrown-off", H: "stale" });
    assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, ["C"]);
  });

  test("one held for Expected Finish and more stays held, and what follows it matches", () => {
    assert.deepEqual(resultsOf(withLimitations("expected-finish", "suspend-resume")), { A: "unexplained", C: "matches", H: "not-compared" });
    const alsoLate = compared(edited(edits, "H", (activity) => ({ ...activity, constraint: { kind: "as-late-as-possible" } })), withRecord(p6Dates(schedule), "H", { limitations: ["expected-finish"] }));
    assert.deepEqual(resultsOf(alsoLate), { A: "unexplained", C: "matches", H: "stale" });
  });
});

describe("criterion 23: the cases from the first outside review", () => {
  test("old dates on a completed activity under Retained Logic give no conflicts and nothing unexplained", () => {
    const schedule = madeUp(`A "a" 5d\n\nB "b" 1d\n    preds A FS\n    progress complete 2027-01-04 2027-01-05\n\nC "c" 1d\n    preds B FS\n\nZ "z" 40d\n`);
    const old = { earlyStart: "2027-01-04T08:00", earlyFinish: "2027-01-04T17:00", lateStart: "2027-01-04T08:00", lateFinish: "2027-01-04T17:00" };
    assert.deepEqual(resultsOf(compared(schedule, withStored(p6Dates(schedule), "B", old))), { A: "matches", B: "not-compared", C: "matches", Z: "matches" });
  });

  test("an activity after a stale one is thrown off by the unexplained one before it", () => {
    const schedule = madeUp(`A "a" 1d\n    constraint start-on-or-after 2027-01-13\n\nB "b" 5d\n    preds A FS\n\nC "c" 1d\n    preds B FS\n`, { finishBy: "2027-02-26" });
    const comparisons = compared(withoutConstraint(withDuration(schedule, "B", 10), "A"), p6Dates(schedule));
    assert.deepEqual(resultsOf(comparisons), { A: "unexplained", B: "stale", C: "thrown-off" });
    assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, ["C"]);
  });

  test("a duration mistyped past the year 9999 is stale, and every other activity matches", () => {
    const schedule = madeUp(CHAIN);
    onlyStale(compared(withDuration(schedule, "A", 5_000_000), p6Dates(schedule)), "A", [{ kind: "duration", scheduleMinutes: 2_400_000_000, p6Minutes: 2400 }]);
  });
});

describe("a schedule with every kind of conflict", () => {
  const before = withConstraint(
    madeUp(`A "a" 5d\n\nB "b" 5d\n\nC "c" 5d\n    constraint start-on 2027-01-11\n\nD "d" 1d\n    preds C FS\n\nZ "z" 40d\n`),
    "D",
    "start-on-or-after",
    "2027-01-20T08:00",
  );
  const constraint = { kind: "start-on", at: "2027-01-14T08:00" } as const;
  const links = [["B", "SS", 2], ["B", "FS", 0], ["A", "FF", 9]] as const;
  const after = links.reduce(
    (schedule, [predecessor, type, lag]) => withPredecessor(schedule, "C", predecessor, type, lag),
    withDataDate(withConstraint(withDuration(before, "C", 10), "C", constraint.kind, constraint.at), "2027-01-12T08:00"),
  );
  const records = p6Dates(before);

  test("lists each conflict once: duration, relationships by predecessor and type, constraint, data date", () => {
    const expected: unknown[] = [
      { kind: "duration", scheduleMinutes: 4800, p6Minutes: 2400 },
      relationship("A", "FF"),
      relationship("B", "FS"),
      relationship("B", "SS"),
      { kind: "constraint", constraint },
      { kind: "data-date" },
    ];
    const comparisons = compared(after, records);
    assert.deepEqual(conflictsOf(comparisons, "C"), expected);
    const listedBackwards = edited(after, "C", (activity) => ({ ...activity, predecessors: [...activity.predecessors].reverse() }));
    assert.deepEqual(compared(listedBackwards, records), comparisons);
    assert.deepEqual(resultsOf(comparisons), { A: "stale", B: "stale", C: "stale", D: "matches", Z: "stale" });
  });

  test("criterion 14: the read isn't changed", () => {
    const read = structuredClone({ schedule: after, activities: records });
    const copy = structuredClone(read);
    compareWithP6(frozen(read));
    assert.deepEqual(read, copy);
  });
});
