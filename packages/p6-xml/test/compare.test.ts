import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { ACTIVITY_KINDS, CONSTRAINT_KINDS, diagnosticCodes, localDateTimeSchema, type LimitationCode, type Schedule } from "@opencpm/lang";
import { compareWithP6, type NotComparedReason } from "../src/compare/compareWithP6.ts";
import type { CodeTreatments, ImportTreatments } from "../src/compare/treatment.ts";
import { LIMITATION_ISSUES, type RecordedLimitation, type StoredDates } from "../src/read.ts";
import { readFixture } from "./fixtures.ts";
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
  withStored,
  type P6Records,
} from "./p6Dates.ts";

const compared = (schedule: Schedule, records: P6Records = p6Dates(schedule)) => compareWithP6({ schedule, activities: records });
const reasonFor = (id: string, schedule: Schedule, records?: P6Records): NotComparedReason => resultOf(compared(schedule, records), id, "not-compared").reason;

const CHAIN = `A "a" 1d\n\nB "b" 2d\n    preds A FS\n\nC "c" 1d\n    preds B FS\n`;
const chain = () => madeUp(CHAIN);

const without = (records: P6Records, id: string, ...dates: (keyof StoredDates)[]) => {
  const stored = { ...records.get(id)!.stored };
  for (const date of dates) delete stored[date];
  return withRecord(records, id, { stored });
};

describe("criterion 8: why an activity wasn't compared", () => {
  test("it's complete", () => {
    const schedule = madeUp(`A "a" 1d\n    progress complete 2027-01-04 2027-01-05\n\nB "b" 2d\n    preds A FS\n`);
    assert.deepEqual(compared(schedule), [
      { id: "A", result: "not-compared", reason: { kind: "complete" } },
      { id: "B", result: "matches" },
    ]);
  });

  const early = ["earlyStart", "earlyFinish"] as const;
  const late = ["lateStart", "lateFinish"] as const;
  for (const missing of [early, late, [...early, ...late], ...[...early, ...late].map((date) => [date])]) {
    test(`P6 stored no ${missing.join(", ")}`, () => {
      const schedule = chain();
      const comparisons = compared(schedule, without(p6Dates(schedule), "C", ...missing));
      assert.deepEqual(resultOf(comparisons, "C", "not-compared").reason, { kind: "no-p6-dates" });
    });
  }

  for (const [start, finish] of [early, late]) {
    test(`P6 stored ${finish} before ${start}, on an activity and on a milestone`, () => {
      const schedule = madeUp(`${CHAIN}\nM "m" milestone finish\n    preds C FS\n`);
      const records = p6Dates(schedule);
      for (const id of ["C", "M"]) {
        const reversed = withRecord(records, id, { stored: { ...records.get(id)!.stored, [finish]: "2027-01-04T17:00" } });
        assert.deepEqual(reasonFor(id, schedule, reversed), { kind: "no-p6-dates" });
      }
    });
  }

  test("a milestone needs only one early and one late date, whichever P6 Professional stored", () => {
    const schedule = madeUp(`${CHAIN}\nM "m" milestone finish\n    preds C FS\n`);
    const records = p6Dates(schedule);
    for (const missing of [["earlyStart", "lateStart"], ["earlyFinish", "lateFinish"], ["earlyStart", "lateFinish"]] as const) {
      assert.deepEqual(resultsOf(compared(schedule, without(records, "M", ...missing))), { A: "matches", B: "matches", C: "matches", M: "matches" });
    }
    for (const missing of [early, late]) assert.deepEqual(reasonFor("M", schedule, without(records, "M", ...missing)), { kind: "no-p6-dates" });
  });

  test("an activity added since the last F9, linked to a level of effort directly or through complete work, leaves every other one matching", () => {
    const crane = (links: string) => `\nL "crane" level-of-effort\n    preds ${links}\n`;
    const ahead = `D "d" 1d\n    progress complete 2027-01-04 2027-01-04\n\n`;
    for (const [before, added, results] of [
      [CHAIN + crane("A SS, C FF"), `\nNEW "new" 90d\n    preds A FS\n${crane("A SS, C FF, NEW SS, NEW FF")}`, {}],
      [ahead + CHAIN + crane("D SS, C FF"), `\nNEW "new" 2d\n    preds D FS\n${crane("D SS, C FF")}`, { D: "not-compared" }],
      [CHAIN + crane("A SS, C FF"), `\nNEW "new" 2d\n    progress started 2027-01-04 remaining 1d\n${crane("A SS, C FF, NEW SS")}`, {}],
    ] as const) {
      for (const outOfSequence of ["progress-override", "retained-logic"]) {
        const [withoutTheCrane] = before.split(`\nL "crane"`);
        const schedule = madeUp(withoutTheCrane + added, { outOfSequence });
        const records = withRecord(p6Dates(madeUp(before, { outOfSequence })), "NEW", { stored: {} });
        assert.deepEqual(resultsOf(compared(schedule, records)), { A: "matches", B: "matches", C: "matches", L: "matches", NEW: "not-compared", ...results });
      }
    }
  });

  test("an activity with no P6 dates, added after an open end and long enough to finish last, leaves every other one matching", () => {
    for (const options of ["open-ends-critical yes", "open-ends-critical no"]) {
      const before = madeUp(`${CHAIN}\nD "d" 1d\n    preds A FS\n`, { options });
      const after = madeUp(`${CHAIN}\nD "d" 1d\n    preds A FS\n\nNEW "new" 90d\n    preds D FS\n`, { options });
      const comparisons = compared(after, withRecord(p6Dates(before), "NEW", {}));
      assert.deepEqual(resultsOf(comparisons), { A: "matches", B: "matches", C: "matches", D: "matches", NEW: "not-compared" });
    }
  });

  const LIMITED: Record<Exclude<LimitationCode, "C0912" | "C0913">, { schedule: () => Schedule; others: "matches" | "not-compared" }> = {
    C0911: { schedule: () => madeUp(`${CHAIN}\nL "l" 1d\n    preds A FS\n    constraint as-late-as-possible\n\nN "n" 1d\n    preds L FS\n`), others: "matches" },
    C0915: { schedule: () => madeUp(`${CHAIN}\nL "l" 1d\n`, { outOfSequence: "actual-dates" }), others: "not-compared" },
    C0916: { schedule: () => madeUp(`${CHAIN}\nL "l" 1d\n`, { options: "ss-lag-from actual-start" }), others: "not-compared" },
  };
  for (const [code, { schedule, others }] of Object.entries(LIMITED)) {
    test(`${code}: ${diagnosticCodes[code as keyof typeof LIMITED].summary}`, () => {
      const limited = schedule();
      const records = others === "matches" ? p6Dates(limited) : p6Dates(madeUp(`${CHAIN}\nL "l" 1d\n`));
      const comparisons = compared(limited, records);
      assert.deepEqual(resultOf(comparisons, "L", "not-compared").reason, { kind: "not-calculated", code });
      assert.deepEqual([...new Set(comparisons.filter(({ id }) => id !== "L").map(({ result }) => result))], [others]);
    });
  }

  test("a level of effort over As Late As Possible work is compared, because that work has P6's own dates here", () => {
    const schedule = madeUp(`${CHAIN}\nLATE "late" 1d\n    preds A FS\n    constraint as-late-as-possible\n\nL "l" level-of-effort\n    preds LATE SS, C FF\n`);
    const comparisons = compared(schedule);
    assert.deepEqual(resultsOf(comparisons), { A: "matches", B: "matches", C: "matches", L: "matches", LATE: "not-compared" });
  });

  for (const [limitation, issue] of Object.entries(LIMITATION_ISSUES)) {
    test(`the import's limitation, ${limitation}`, () => {
      const schedule = chain();
      const comparisons = compared(schedule, withRecord(p6Dates(schedule), "B", { limitations: [limitation as RecordedLimitation] }));
      assert.deepEqual(resultOf(comparisons, "B", "not-compared").reason, { kind: "import-limitation", limitation, issue });
      assert.deepEqual(resultsOf(comparisons), { A: "matches", B: "not-compared", C: "matches" });
    });
  }

  test("a Longest Path schedule compares normally", () => {
    assert.deepEqual(resultsOf(compared(madeUp(CHAIN, { options: "critical longest-path" }))), { A: "matches", B: "matches", C: "matches" });
  });

  test("a logic loop gives every open activity C0604, even with no P6 dates on one in the loop", () => {
    const done = `\nDONE "done" 1d\n    progress complete 2027-01-04 2027-01-05\n`;
    const schedule = madeUp(CHAIN + done);
    const [last] = madeUp(`C "c" 1d\n\nA "a" 1d\n    preds C FS\n`).activities.slice(1);
    const looped = edited(schedule, "A", (activity) => ({ ...activity, predecessors: last!.predecessors }));
    const comparisons = compared(looped, withRecord(p6Dates(schedule), "B", { stored: {} }));
    for (const id of ["A", "B", "C"]) assert.deepEqual(resultOf(comparisons, id, "not-compared").reason, { kind: "not-calculated", code: "C0604" });
    assert.deepEqual(resultOf(comparisons, "DONE", "not-compared").reason, { kind: "complete" });
  });

  test("dates outside the years 0000 to 9999 give every open activity C0803", () => {
    const schedule = chain();
    const finishBy = localDateTimeSchema.parse("0000-01-02T08:00");
    const comparisons = compared({ ...schedule, project: { ...schedule.project, finishBy } }, p6Dates(schedule));
    for (const { id } of comparisons) assert.deepEqual(resultOf(comparisons, id, "not-compared").reason, { kind: "not-calculated", code: "C0803" });
  });
});

describe("levels of effort in the P6 check", () => {
  const CRANE = `L "crane" level-of-effort\n    preds A SS, C FF\n`;
  const IN_PROGRESS = `${CHAIN.replace('A "a" 1d', 'A "a" 3d\n    progress started 2027-01-06 remaining 1d')}\n${CRANE.replace("level-of-effort", "level-of-effort\n    progress started 2027-01-06")}`;
  const ALL_MATCH = { A: "matches", B: "matches", C: "matches", L: "matches" };
  const crane = () => madeUp(`${CHAIN}\n${CRANE}`);

  test("one not started and one in progress match on all four dates, Remaining and At Completion", () => {
    for (const [activities, stored, durations] of [
      [`${CHAIN}\n${CRANE}`, { earlyStart: "2027-01-11T08:00", earlyFinish: "2027-01-14T17:00", lateStart: "2027-01-11T08:00", lateFinish: "2027-01-14T17:00" }, { remaining: 1920, atCompletion: 1920 }],
      [IN_PROGRESS, { earlyStart: "2027-01-11T08:00", earlyFinish: "2027-01-14T17:00", lateStart: "2027-01-11T08:00", lateFinish: "2027-01-14T17:00" }, { remaining: 1920, atCompletion: 3360 }],
    ] as const) {
      const schedule = madeUp(activities);
      assert.deepEqual(p6Dates(schedule).get("L"), { limitations: [], stored, durations });
      assert.deepEqual(resultsOf(compared(schedule)), ALL_MATCH);
    }
  });

  test("one wrong date or duration on it is unexplained, whichever it is, and nothing else changes", () => {
    for (const activities of [`${CHAIN}\n${CRANE}`, IN_PROGRESS]) {
      const schedule = madeUp(activities);
      const records = p6Dates(schedule);
      const { stored, durations } = records.get("L")!;
      const wrong: [string, P6Records][] = [
        ["earlyStart", withStored(records, "L", { earlyStart: "2027-01-12T08:00" })],
        ["earlyFinish", withStored(records, "L", { earlyFinish: "2027-01-13T17:00" })],
        ["lateStart", withStored(records, "L", { lateStart: "2027-01-12T08:00" })],
        ["lateFinish", withStored(records, "L", { lateFinish: "2027-01-13T17:00" })],
        ["remaining", withRecord(records, "L", { stored, durations: { ...durations, remaining: 960 } })],
        ["atCompletion", withRecord(records, "L", { stored, durations: { ...durations, atCompletion: 960 } })],
      ];
      for (const [name, changed] of wrong) {
        const comparisons = compared(schedule, changed);
        assert.deepEqual(resultsOf(comparisons), { ...ALL_MATCH, L: "unexplained" }, name);
        const { differences, throwsOff } = resultOf(comparisons, "L", "unexplained");
        assert.deepEqual(differences.map(({ date, duration }) => date ?? duration), [name]);
        assert.deepEqual(throwsOff, []);
      }
    }
  });

  test("AC 19: one linked to another, in either direction, a complete one included, isn't compared, and the rest match", () => {
    const linked = (progress: string) => madeUp(`${CHAIN}\n${CRANE}\nHOIST "hoist" level-of-effort\n    preds L SS, C FF\n${progress}\nOTHER "other" level-of-effort\n    preds A SS, C FF\n`);
    const [open, complete] = [linked(""), linked("    progress complete 2027-01-04 2027-01-05\n")];
    for (const id of ["L", "HOIST"]) assert.deepEqual(reasonFor(id, open), { kind: "linked-level-of-effort" });
    assert.deepEqual(reasonFor("L", complete), { kind: "linked-level-of-effort" });
    assert.deepEqual(reasonFor("HOIST", complete), { kind: "complete" });
    for (const schedule of [open, complete]) assert.deepEqual(resultsOf(compared(schedule)), { ...ALL_MATCH, L: "not-compared", HOIST: "not-compared", OTHER: "matches" });
  });

  test("one with no P6 dates, or only some, isn't compared, and the rest match", () => {
    const records = p6Dates(crane());
    for (const changed of [withRecord(records, "L", { stored: {} }), without(records, "L", "lateFinish")]) {
      assert.deepEqual(reasonFor("L", crane(), changed), { kind: "no-p6-dates" });
      assert.deepEqual(resultsOf(compared(crane(), changed)), { ...ALL_MATCH, L: "not-compared" });
    }
  });

  test("a suspended one that ends after all other work isn't compared, and moves neither the project finish nor anything's late dates", () => {
    const schedule = madeUp(`${CHAIN}\n${CRANE}\nLONG "long" level-of-effort\n    preds A SS, C FF+60d\n`);
    const records = withRecord(p6Dates(schedule), "LONG", { limitations: ["suspend-resume"] });
    assert.ok(records.get("LONG")!.stored.earlyFinish! > records.get("C")!.stored.earlyFinish!);
    assert.deepEqual(reasonFor("LONG", schedule, records), { kind: "import-limitation", limitation: "suspend-resume", issue: LIMITATION_ISSUES["suspend-resume"] });
    assert.deepEqual(resultsOf(compared(schedule, records)), { ...ALL_MATCH, LONG: "not-compared" });
  });

  describe("AC 20: linked work changed without F9 leaves it matching", () => {
    const changes: [string, (schedule: Schedule) => Schedule, Record<string, string>][] = [
      ["a longer duration", (schedule) => withDuration(schedule, "C", 10), { C: "stale" }],
      ["a shorter duration", (schedule) => withDuration(schedule, "B", 1), { B: "stale" }],
      ["a relationship added between them", (schedule) => withPredecessor(schedule, "C", "A", "FS", 9), { C: "stale" }],
      ["a constraint added", (schedule) => withConstraint(schedule, "A", "start-on-or-after", "2027-01-20T08:00"), { A: "stale" }],
      ["a data date moved a week later", (schedule) => withDataDate(schedule, "2027-01-18T08:00"), { A: "stale", B: "stale", C: "stale" }],
    ];
    for (const [what, change, stale] of changes) {
      test(what, () => {
        assert.deepEqual(resultsOf(compared(change(crane()), p6Dates(crane()))), { ...ALL_MATCH, ...stale });
      });
    }

    test("a longer duration whose early finish P6 has already moved", () => {
      const records = withStored(p6Dates(crane()), "C", { earlyFinish: "2027-01-27T17:00" });
      assert.deepEqual(resultsOf(compared(withDuration(crane(), "C", 10), records)), { ...ALL_MATCH, C: "stale" });
    });

    test("an activity whose stale successor sets both ends of it", () => {
      const schedule = madeUp(`${CHAIN}\nL "crane" level-of-effort\n    preds B SS, B FF\n`);
      const longer = withDuration(withPredecessor(schedule, "B", "A", "SS", 3), "A", 4);
      assert.deepEqual(resultsOf(compared(longer, p6Dates(schedule))), { ...ALL_MATCH, A: "stale", B: "stale" });
    });
  });

  test("AC 20: its own relationship changed without F9 makes it unexplained, not stale, and throws off nothing", () => {
    for (const change of [(schedule: Schedule) => withPredecessor(schedule, "L", "B", "SS", -5), (schedule: Schedule) => withPredecessor(schedule, "L", "C", "FF", 3)]) {
      const comparisons = compared(change(crane()), p6Dates(crane()));
      assert.deepEqual(resultsOf(comparisons), { ...ALL_MATCH, L: "unexplained" });
      assert.deepEqual(resultOf(comparisons, "L", "unexplained").throwsOff, []);
    }
  });

  test("linked work completed on another date without F9 makes it unexplained, because the file doesn't hold the date P6 used", () => {
    const work = (progress: string) => madeUp(`${CHAIN.replace('A "a" 1d', `A "a" 3d\n    progress ${progress}`)}\n${CRANE.replace("level-of-effort", "level-of-effort\n    progress started 2027-01-06")}`);
    const comparisons = compared(work("complete 2027-01-07 2027-01-08"), p6Dates(work("started 2027-01-06 remaining 1d")));
    assert.equal(resultOf(comparisons, "L", "unexplained").id, "L");
    assert.deepEqual(resultOf(comparisons, "L", "unexplained").throwsOff, []);
  });

  test("linked work's actual start changed without F9 makes it unexplained by its At Completion alone, held against the start OpenCPM uses", () => {
    const work = (start: string) => madeUp(`W "w" 5d\n    progress started ${start} remaining 2d\n\nL "crane" level-of-effort\n    progress started 2027-01-07\n    preds W SS, W FF\n`);
    const comparisons = compared(work("2027-01-08"), p6Dates(work("2027-01-07")));
    assert.deepEqual(resultOf(comparisons, "L", "unexplained").differences.map(({ date, duration }) => date ?? duration), ["atCompletion"]);
  });

  test("its own dates never move the data date the check works out", () => {
    const comparisons = compared(crane(), withStored(p6Dates(crane()), "L", { earlyStart: "2027-01-04T08:00" }));
    assert.deepEqual(resultsOf(comparisons), { ...ALL_MATCH, L: "unexplained" });
  });

  describe("linked to an unexplained activity, it's thrown off, and on that activity's list", () => {
    const FINISH_BY = "2027-02-26";
    const afterRemoving = (schedule: Schedule, ...ids: string[]) => compared(withoutConstraint(schedule, ...ids), p6Dates(schedule));
    const constrainedChain = (id: string, constraint: string) => CHAIN.replace(new RegExp(`(${id} "[a-z]" [0-9]d\\n)`), `$1    constraint ${constraint}\n`);

    test("by its early dates", () => {
      const comparisons = afterRemoving(madeUp(`${constrainedChain("A", "start-on-or-after 2027-01-13")}\n${CRANE}`, { finishBy: FINISH_BY }), "A");
      assert.deepEqual(resultsOf(comparisons), { A: "unexplained", B: "thrown-off", C: "thrown-off", L: "thrown-off" });
      assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, ["B", "C", "L"]);
      assert.deepEqual(resultOf(comparisons, "L", "thrown-off").differences, [
        { date: "earlyStart", p6: "2027-01-13T08:00", opencpm: "2027-01-11T08:00", workMinutes: -960 },
        { date: "earlyFinish", p6: "2027-01-18T17:00", opencpm: "2027-01-14T17:00", workMinutes: -960 },
      ]);
    });

    test("by its late dates, with the level of effort as the predecessor", () => {
      const schedule = madeUp(`L "crane" level-of-effort\n\n${constrainedChain("C", "finish-on-or-before 2027-01-20").replace("preds B FS", "preds B FS, L FF")}`, { finishBy: FINISH_BY });
      const comparisons = afterRemoving(schedule, "C");
      assert.deepEqual(resultsOf(comparisons), { A: "thrown-off", B: "thrown-off", C: "unexplained", L: "thrown-off" });
      assert.deepEqual(resultOf(comparisons, "C", "unexplained").throwsOff, ["A", "B", "L"]);
    });

    test("by At Completion alone, which follows from early dates", () => {
      const schedule = madeUp(
        `A "a" 1d\n    constraint start-on-or-after 2027-01-13\n\nB "b" 5d\n\nZ "z" 1d\n    constraint finish-on-or-before 2027-01-20\n\nL "crane" level-of-effort\n    preds A SS-4d, B FF, Z FF\n`,
        { finishBy: FINISH_BY },
      );
      const comparisons = afterRemoving(schedule, "A", "Z");
      assert.deepEqual(resultOf(comparisons, "L", "thrown-off").differences, [{ duration: "atCompletion", p6: 3360, opencpm: 4320 }]);
      assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, ["L"]);
      assert.deepEqual(resultOf(comparisons, "Z", "unexplained").throwsOff, []);
    });

    test("not on the list of one it isn't linked to", () => {
      const schedule = madeUp(`${constrainedChain("A", "start-on-or-after 2027-01-13")}\nL "crane" level-of-effort\n    preds C SS, C FF\n`, { finishBy: FINISH_BY });
      const comparisons = afterRemoving(schedule, "A");
      assert.equal(resultOf(comparisons, "L", "thrown-off").id, "L");
      assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, ["B", "C"]);
    });

    test("not on the list of a linked one whose own difference is in the other dates", () => {
      const schedule = madeUp(`${constrainedChain("A", "start-on-or-after 2027-01-13")}\nZ "z" 1d\n    constraint finish-on-or-before 2027-01-20\n\nL "crane" level-of-effort\n    preds A SS, C FF, Z FF\n`, { finishBy: FINISH_BY });
      const comparisons = afterRemoving(schedule, "A", "Z");
      assert.deepEqual(resultOf(comparisons, "L", "thrown-off").differences.map(({ date }) => date), ["earlyStart", "earlyFinish"]);
      assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, ["B", "C", "L"]);
      assert.deepEqual(resultOf(comparisons, "Z", "unexplained").throwsOff, []);
    });

    test("one that's wrong itself is still unexplained, and on no list", () => {
      const schedule = madeUp(`${constrainedChain("A", "start-on-or-after 2027-01-13")}\n${CRANE}`, { finishBy: FINISH_BY });
      const comparisons = compared(withoutConstraint(schedule, "A"), withStored(p6Dates(schedule), "L", { earlyFinish: "2027-02-01T17:00" }));
      assert.deepEqual(resultOf(comparisons, "L", "unexplained").differences, [{ date: "earlyFinish", p6: "2027-02-01T17:00", opencpm: "2027-01-18T17:00", workMinutes: -4800 }]);
      assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, ["B", "C"]);
    });
  });

  test("one that only P6's own dates push past the year 9999 stops the check with C0803, as any date out of range does, but not when it isn't compared", () => {
    const work = `A "a" 1d\n    constraint start-on-or-after 2127-01-13\n\nB "b" 1d\n`;
    const records = withRecord(p6Dates(madeUp(work)), "L", { stored: p6Dates(crane()).get("L")!.stored });
    const schedule = withoutConstraint(madeUp(`${work}\nL "crane" level-of-effort\n    preds A SS, A FF+2070000d\n`), "A");
    const comparisons = compared(withDuration(schedule, "A", 2), records);
    assert.deepEqual(resultsOf(comparisons), { A: "stale", B: "not-compared", L: "not-compared" });
    for (const id of ["B", "L"]) assert.deepEqual(resultOf(comparisons, id, "not-compared").reason, { kind: "not-calculated", code: "C0803" });

    const notCompared = compared(withDuration(schedule, "A", 2), withRecord(records, "L", { stored: {} }));
    const withoutIt = compared(withDuration(withoutConstraint(madeUp(work), "A"), "A", 2), records);
    assert.deepEqual(notCompared.filter(({ id }) => id !== "L"), withoutIt);
  });

  test("work whose P6 finish, worked out from before its duration changed, falls past the year 9999 is still stale, and nothing throws", () => {
    const records = withStored(p6Dates(crane()), "C", { earlyStart: "9999-12-31T08:00", earlyFinish: "9999-12-31T17:00", lateStart: "9999-12-30T08:00", lateFinish: "9999-12-31T17:00" });
    assert.equal(resultOf(compared(withDuration(crane(), "C", 5), records), "C", "stale").id, "C");

    const pair = madeUp(`C "c" 2d\n\nD "d" 1d\n    preds C FF-2d\n`);
    const halfADayEarly = { earlyStart: "9999-12-29T12:00", earlyFinish: "9999-12-30T12:00", lateStart: "9999-12-30T08:00", lateFinish: "9999-12-30T17:00" };
    const pairRecords = withStored(withStored(p6Dates(pair), "C", records.get("C")!.stored), "D", halfADayEarly);
    assert.deepEqual(resultOf(compared(withDuration(pair, "C", 5), pairRecords), "D", "stale").conflicts, [{ kind: "relationship", predecessor: "C", type: "FF" }]);
  });

  test("one whose linked work was all completed after the last F9 comes out complete, so it isn't compared", () => {
    const work = (progress: string) => madeUp(`W "w" 2d\n${progress}\nZ "z" 5d\n\nL "crane" level-of-effort\n    progress started 2027-01-07\n    preds W SS, W FF\n`);
    const comparisons = compared(work("    progress complete 2027-01-07 2027-01-08\n"), p6Dates(work("    progress started 2027-01-07 remaining 1d\n")));
    assert.deepEqual(resultsOf(comparisons), { L: "not-compared", W: "not-compared", Z: "matches" });
    assert.deepEqual(resultOf(comparisons, "L", "not-compared").reason, { kind: "complete" });
  });
});

test("criterion 11: Actual Dates gives every open activity C0915, ahead of its own limitation, and every complete one complete", () => {
  const activities = `${CHAIN}\nL "l" 1d\n    constraint as-late-as-possible\n\nDONE "done" 1d\n    progress complete 2027-01-04 2027-01-05\n`;
  const comparisons = compared(madeUp(activities, { outOfSequence: "actual-dates" }), p6Dates(madeUp(activities)));
  for (const id of ["A", "B", "C", "L"]) assert.deepEqual(resultOf(comparisons, id, "not-compared").reason, { kind: "not-calculated", code: "C0915" });
  assert.deepEqual(resultOf(comparisons, "DONE", "not-compared").reason, { kind: "complete" });
});

test("the results come back sorted by Activity ID", () => {
  const activities = `B "b" 1d\n\nA10 "a10" 1d\n\nA2 "a2" 1d\n\nA "a" 1d\n`;
  const records = p6Dates(madeUp(activities));
  for (const outOfSequence of ["retained-logic", "actual-dates"]) {
    assert.deepEqual(compared(madeUp(activities, { outOfSequence }), records).map(({ id }) => id), ["A", "A10", "A2", "B"]);
  }
});

test("criterion 12: an import's read and a plain object holding the same schedule, limitations, dates and durations give the same result, and anything else on it is ignored", () => {
  const read = readFixture("p11");
  const plain = {
    schedule: read.schedule,
    activities: new Map([...read.activities].map(([id, { limitations, stored, durations }]) => [id, { limitations, stored, durations }])),
    more: "ignored",
  };
  plain.activities.set("NOT-IN-THE-SCHEDULE", { limitations: [], stored: {}, durations: {} });
  assert.deepEqual(compareWithP6(plain), compareWithP6(read));
});

test("criterion 13: anything but a read is refused, naming the activity and the problem", () => {
  const call = compareWithP6 as (read: unknown) => unknown;
  const schedule = chain();
  const records = p6Dates(schedule);
  const withEntry = (entry: unknown) => ({ schedule, activities: new Map<string, unknown>([...records, ["B", entry]]) });
  const stored = records.get("B")!.stored;
  const refusals: [string, unknown, RegExp][] = [
    ["nothing", undefined, /^compareWithP6 needs the read importP6Xml returns: it got undefined$/],
    ["null", null, /it got null$/],
    ["a list", [], /it got a list$/],
    ["the whole import result", { read: { schedule, activities: records }, diagnostics: [] }, /^compareWithP6 needs a Schedule/],
    ["a schedule with a duration missing", { schedule: edited(schedule, "B", ({ ...activity }) => ({ ...activity, duration: undefined }) as never), activities: records }, /^compareWithP6 needs a Schedule: activities\[1\]\.duration/],
    ["no activities", { schedule }, /activities is undefined, not a Map$/],
    ["activities in an object", { schedule, activities: Object.fromEntries(records) }, /activities is an object, not a Map$/],
    ["no entry for an activity", { schedule, activities: new Map([...records].filter(([id]) => id !== "B")) }, /activities has no entry for B$/],
    ["an entry that isn't an object", withEntry("dates"), /the entry for B is "dates"$/],
    ["a null entry", withEntry(null), /the entry for B is null$/],
    ["an entry with no limitations", withEntry({ stored }), /B has no list of limitations$/],
    ["a limitation OpenCPM doesn't know", withEntry({ limitations: ["leveled"], stored }), /B has the limitation "leveled", which OpenCPM doesn't know$/],
    ["an undefined limitation", withEntry({ limitations: [undefined], stored }), /B has the limitation undefined/],
    ["an entry with no stored dates", withEntry({ limitations: [] }), /B has no stored dates/],
    ["stored dates in a Map", withEntry({ limitations: [], stored: new Map(Object.entries(stored)) }), /B has no stored dates/],
    ["a stored field that isn't a date", withEntry({ limitations: [], stored: { ...stored, totalFloat: 0 } }), /B stores totalFloat, which isn't an early or late date$/],
    ["a stored date with seconds", withEntry({ limitations: [], stored: { ...stored, earlyStart: "2027-01-12T08:00:00" } }), /B's earlyStart is "2027-01-12T08:00:00", not a date and time such as/],
    ["a stored date that's null", withEntry({ limitations: [], stored: { ...stored, lateFinish: null } }), /B's lateFinish is null/],
    ["durations that aren't an object", withEntry({ limitations: [], stored, durations: [480] }), /B's durations are a list, not an object$/],
    ["a duration P6 doesn't store", withEntry({ limitations: [], stored, durations: { planned: 480 } }), /B's durations hold planned, which isn't remaining or atCompletion$/],
    ["a duration in text", withEntry({ limitations: [], stored, durations: { remaining: "480" } }), /B's remaining is "480", not a number of work minutes$/],
    ["a duration that isn't a number", withEntry({ limitations: [], stored, durations: { atCompletion: NaN } }), /B's atCompletion is NaN, not a number of work minutes$/],
    ["an endless duration", withEntry({ limitations: [], stored, durations: { atCompletion: Infinity } }), /B's atCompletion is Infinity, not a number of work minutes$/],
    ["a negative duration", withEntry({ limitations: [], stored, durations: { remaining: -1 } }), /B's remaining is -1, not a number of work minutes$/],
  ];
  for (const [what, read, message] of refusals) {
    assert.throws(() => call(read), (error) => error instanceof TypeError && message.test(error.message), what);
  }
});

test("a stored date that's present but undefined counts as missing", () => {
  const schedule = chain();
  assert.deepEqual(reasonFor("C", schedule, withRecord(p6Dates(schedule), "C", { stored: { ...p6Dates(schedule).get("C")!.stored, ...{ lateStart: undefined } } as StoredDates })), { kind: "no-p6-dates" });
});

test("criterion 14: the read isn't changed, on a P6 schedule with activities of all five results", () => {
  const { schedule, activities } = readFixture("p11");
  const read = structuredClone({ schedule, activities: new Map(activities) });
  const before = structuredClone(read);
  compareWithP6(frozen(read));
  assert.deepEqual(read, before);
});

describe("criterion 15: a new limitation, or a feature that ships, can't be forgotten", () => {
  type Fits<Table, Needed> = Table extends Needed ? true : false;

  test("a treatment table missing one limitation code, or one import limitation, doesn't fit its type", () => {
    const codes: Fits<CodeTreatments, CodeTreatments> = true;
    const withoutOneActivityCode: Fits<Omit<CodeTreatments, "C0911">, CodeTreatments> = false;
    const withoutOneScheduleCode: Fits<Omit<CodeTreatments, "C0913">, CodeTreatments> = false;
    const everyCode: Fits<CodeTreatments, Record<LimitationCode, string>> = true;
    const limitations: Fits<ImportTreatments, Record<RecordedLimitation, string>> = true;
    const withoutOneLimitation: Fits<Omit<ImportTreatments, "suspend-resume">, ImportTreatments> = false;
    assert.deepEqual([codes, withoutOneActivityCode, withoutOneScheduleCode, everyCode, limitations, withoutOneLimitation], [true, false, false, true, true, false]);
  });

  const KINDS_WITH_WORK_OR_A_POINT = ["activity", "milestone"];
  const NAMES_ONLY_THE_CALCULATION_USES = [...ACTIVITY_KINDS.filter((kind) => !KINDS_WITH_WORK_OR_A_POINT.includes(kind)), ...CONSTRAINT_KINDS];
  const namedIn = (source: string) => NAMES_ONLY_THE_CALCULATION_USES.filter((name) => source.includes(name));

  test("the comparison's source names no level of effort and no kind of constraint", () => {
    const folder = new URL("../src/compare/", import.meta.url);
    const files = readdirSync(folder);
    assert.ok(files.length > 0);
    assert.deepEqual(files.flatMap((file) => namedIn(readFileSync(new URL(file, folder), "utf8")).map((name) => `${file}: ${name}`)), []);
  });

  test("the rule catches one of each", () => {
    assert.deepEqual(namedIn('activity.kind === "level-of-effort"'), ["level-of-effort"]);
    assert.deepEqual(namedIn('constraint?.kind === "as-late-as-possible"'), ["as-late-as-possible"]);
    assert.deepEqual(namedIn('case "finish-on":'), ["finish-on"]);
  });
});
