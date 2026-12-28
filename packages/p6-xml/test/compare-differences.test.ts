import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { localDateTimeSchema, type Schedule } from "@opencpm/lang";
import { compareWithP6 } from "../src/compare/compareWithP6.ts";
import { edited, madeUp, p6Dates, resultOf, resultsOf, withoutConstraint, withPredecessor, withDuration, withRecord, type P6Records } from "./p6Dates.ts";

const FINISH_BY = "2027-02-26";

const compared = (schedule: Schedule, records: P6Records) => compareWithP6({ schedule, activities: records });

const afterRemovingConstraints = (schedule: Schedule, ...ids: string[]) => compared(withoutConstraint(schedule, ...ids), p6Dates(schedule));

describe("criterion 9: where the differences start, and what each may have thrown off", () => {
  test("an unexplained early date throws off the activities after it, and only those", () => {
    const schedule = madeUp(
      `P "p" 1d\n\nA "a" 1d\n    preds P FS\n    constraint start-on-or-after 2027-01-13\n\nB "b" 1d\n    preds A FS\n\nC "c" 1d\n    preds B FS\n\nZ "z" 1d\n    preds P FS\n`,
      { finishBy: FINISH_BY },
    );
    const comparisons = afterRemovingConstraints(schedule, "A");
    assert.deepEqual(resultsOf(comparisons), { A: "unexplained", B: "thrown-off", C: "thrown-off", P: "matches", Z: "matches" });
    assert.deepEqual(resultOf(comparisons, "A", "unexplained"), {
      id: "A",
      result: "unexplained",
      differences: [
        { date: "earlyStart", p6: "2027-01-13T08:00", opencpm: "2027-01-12T08:00", workMinutes: -480 },
        { date: "earlyFinish", p6: "2027-01-13T17:00", opencpm: "2027-01-12T17:00", workMinutes: -480 },
      ],
      throwsOff: ["B", "C"],
    });
    assert.deepEqual(resultOf(comparisons, "C", "thrown-off").differences, [
      { date: "earlyStart", p6: "2027-01-15T08:00", opencpm: "2027-01-14T08:00", workMinutes: -480 },
      { date: "earlyFinish", p6: "2027-01-15T17:00", opencpm: "2027-01-14T17:00", workMinutes: -480 },
    ]);
  });

  test("an unexplained late date throws off the activities before it, and only those", () => {
    const schedule = madeUp(`A "a" 1d\n\nB "b" 1d\n    preds A FS\n\nC "c" 1d\n    preds B FS\n    constraint finish-on-or-before 2027-01-15\n\nD "d" 1d\n    preds C FS\n`, {
      finishBy: FINISH_BY,
    });
    const comparisons = afterRemovingConstraints(schedule, "C");
    assert.deepEqual(resultsOf(comparisons), { A: "thrown-off", B: "thrown-off", C: "unexplained", D: "matches" });
    const { differences, throwsOff } = resultOf(comparisons, "C", "unexplained");
    assert.deepEqual(differences.map(({ date }) => date), ["lateStart", "lateFinish"]);
    assert.ok(differences.every((difference) => difference.date !== undefined && difference.workMinutes > 0));
    assert.deepEqual(throwsOff, ["A", "B"]);
  });

  test("one whose early and late dates both differ throws off both ways", () => {
    const schedule = madeUp(`P "p" 1d\n\nA "a" 1d\n    preds P FS\n    constraint start-on 2027-01-13\n\nB "b" 1d\n    preds A FS\n`, { finishBy: FINISH_BY });
    const comparisons = afterRemovingConstraints(schedule, "A");
    const { differences, throwsOff } = resultOf(comparisons, "A", "unexplained");
    assert.deepEqual(differences.map(({ date }) => date), ["earlyStart", "earlyFinish", "lateStart", "lateFinish"]);
    assert.deepEqual(throwsOff, ["B", "P"]);
  });

  test("the first one's list stops at a second one downstream, which is found only in a later round", () => {
    const schedule = madeUp(
      `A "a" 1d\n    constraint start-on-or-after 2027-01-13\n\nB "b" 1d\n    preds A FS\n\nC "c" 1d\n    preds B FS\n    constraint start-on-or-after 2027-01-20\n\nD "d" 1d\n    preds C FS\n`,
      { finishBy: FINISH_BY },
    );
    const comparisons = afterRemovingConstraints(schedule, "A", "C");
    assert.deepEqual(resultsOf(comparisons), { A: "unexplained", B: "thrown-off", C: "unexplained", D: "thrown-off" });
    assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, ["B"]);
    const second = resultOf(comparisons, "C", "unexplained");
    assert.deepEqual(second.throwsOff, ["D"]);
    assert.deepEqual(second.differences[0], { date: "earlyStart", p6: "2027-01-20T08:00", opencpm: "2027-01-15T08:00", workMinutes: -1440 });
    assert.deepEqual(resultOf(comparisons, "D", "thrown-off").differences[0], { date: "earlyStart", p6: "2027-01-21T08:00", opencpm: "2027-01-14T08:00", workMinutes: -2400 });
  });

  test("an early one's list goes past a late-only one", () => {
    const schedule = madeUp(
      `A "a" 1d\n    constraint start-on-or-after 2027-01-13\n\nB "b" 1d\n    preds A FS\n    constraint finish-on-or-before 2027-01-15\n\nC "c" 1d\n    preds B FS\n`,
      { finishBy: FINISH_BY },
    );
    const comparisons = afterRemovingConstraints(schedule, "A", "B");
    assert.deepEqual(resultsOf(comparisons), { A: "unexplained", B: "unexplained", C: "thrown-off" });
    assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, ["C"]);
    const lateOnly = resultOf(comparisons, "B", "unexplained");
    assert.deepEqual(lateOnly.differences.map(({ date }) => date), ["lateStart", "lateFinish"]);
    assert.deepEqual(lateOnly.throwsOff, []);
  });

  test("one found by its early dates keeps the late differences it had in that round, so a late one's list stops there", () => {
    const schedule = madeUp(
      `A "a" 1d\n\nB "b" 1d\n    preds A FS\n    constraint start-on-or-after 2027-01-13\n\nC "c" 1d\n    preds B FS\n    constraint finish-on-or-before 2027-01-15\n`,
      { finishBy: FINISH_BY },
    );
    const comparisons = afterRemovingConstraints(schedule, "B", "C");
    assert.deepEqual(resultsOf(comparisons), { A: "thrown-off", B: "unexplained", C: "unexplained" });
    const { differences, throwsOff } = resultOf(comparisons, "B", "unexplained");
    assert.deepEqual(differences.map(({ date }) => date), ["earlyStart", "earlyFinish", "lateStart", "lateFinish"]);
    assert.deepEqual(throwsOff, ["A"]);
    assert.deepEqual(resultOf(comparisons, "C", "unexplained").throwsOff, []);
  });

  test("an activity after two unexplained ones is on both lists", () => {
    const schedule = madeUp(
      `A "a" 1d\n    constraint start-on-or-after 2027-01-13\n\nB "b" 1d\n    constraint start-on-or-after 2027-01-13\n\nC "c" 1d\n    preds A FS, B FS\n`,
      { finishBy: FINISH_BY },
    );
    const comparisons = afterRemovingConstraints(schedule, "A", "B");
    assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, ["C"]);
    assert.deepEqual(resultOf(comparisons, "B", "unexplained").throwsOff, ["C"]);
  });

  test("an activity whose late dates moved only with the project finish is thrown off, and on no list", () => {
    const schedule = madeUp(`A "a" 1d\n\nZ "z" 5d\n    constraint start-on-or-after 2027-01-20\n`);
    const comparisons = afterRemovingConstraints(schedule, "Z");
    assert.deepEqual(resultsOf(comparisons), { A: "thrown-off", Z: "unexplained" });
    assert.deepEqual(resultOf(comparisons, "Z", "unexplained").throwsOff, []);
  });

  test("17:00 against 08:00 the next workday is a difference of 0 work minutes", () => {
    const schedule = madeUp(`A "a" 1d\n\nM "m" milestone start\n    preds A FS\n`, { finishBy: FINISH_BY });
    const records = p6Dates(schedule);
    const { stored } = records.get("M")!;
    assert.equal(stored.earlyStart, "2027-01-12T08:00");
    const comparisons = compared(schedule, withRecord(records, "M", { stored: { ...stored, earlyStart: localDateTimeSchema.parse("2027-01-11T17:00") } }));
    assert.deepEqual(resultOf(comparisons, "M", "unexplained").differences, [{ date: "earlyStart", p6: "2027-01-11T17:00", opencpm: "2027-01-12T08:00", workMinutes: 0 }]);
  });
});

describe("what the search follows", () => {
  test("a completed activity that carries logic is looked through, both ways", () => {
    const activities = (constraints: { a: string; c: string }) =>
      `A "a" 1d\n${constraints.a}\nB "b" 1d\n    preds A FS\n    progress complete 2027-01-04 2027-01-05\n\nC "c" 1d\n    preds B FS\n${constraints.c}`;
    const early = afterRemovingConstraints(madeUp(activities({ a: "    constraint start-on-or-after 2027-01-13\n", c: "" }), { finishBy: FINISH_BY }), "A");
    assert.deepEqual(resultsOf(early), { A: "unexplained", B: "not-compared", C: "thrown-off" });
    assert.deepEqual(resultOf(early, "A", "unexplained").throwsOff, ["C"]);
    const late = afterRemovingConstraints(madeUp(activities({ a: "", c: "    constraint finish-on-or-before 2027-01-20\n" }), { finishBy: FINISH_BY }), "C");
    assert.deepEqual(resultsOf(late), { A: "thrown-off", B: "not-compared", C: "unexplained" });
    assert.deepEqual(resultOf(late, "C", "unexplained").throwsOff, ["A"]);
  });

  test("a relationship Progress Override ignores isn't followed, and Retained Logic follows it", () => {
    const throwsOff = (outOfSequence: string) => {
      const schedule = madeUp(
        `A "a" 1d\n\nB "b" 5d\n    preds A FS\n    constraint finish-on-or-before 2027-01-20\n    progress started 2027-01-05 remaining 1d\n\nC "c" 1d\n    preds A FS\n    constraint finish-on-or-before 2027-01-20\n`,
        { finishBy: FINISH_BY, outOfSequence },
      );
      const comparisons = afterRemovingConstraints(schedule, "B", "C");
      assert.equal(resultOf(comparisons, "A", "thrown-off").id, "A");
      return ["B", "C"].map((id) => resultOf(comparisons, id, "unexplained").throwsOff);
    };
    assert.deepEqual(throwsOff("progress-override"), [[], ["A"]]);
    assert.deepEqual(throwsOff("retained-logic"), [["A"], ["A"]]);
  });

  test("an activity held to P6's dates isn't looked through", () => {
    const schedule = madeUp(`A "a" 1d\n    constraint start-on-or-after 2027-01-13\n\nH "h" 1d\n    preds A FS\n\nC "c" 1d\n    preds H FS\n    constraint start-on-or-after 2027-01-20\n`, { finishBy: FINISH_BY });
    const comparisons = compared(withoutConstraint(schedule, "A", "C"), withRecord(p6Dates(schedule), "H", { limitations: ["resource-dependent"] }));
    assert.deepEqual(resultsOf(comparisons), { A: "unexplained", C: "unexplained", H: "not-compared" });
    assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, []);
  });

  test("an activity thrown off by another isn't listed when only a held or a matching activity connects it", () => {
    const schedule = madeUp(
      `A "a" 1d\n    constraint start-on-or-after 2027-01-13\n\nM "m" 1d\n    preds A FS\n    constraint start-on-or-after 2027-01-20\n\nE "e" 1d\n    constraint start-on-or-after 2027-01-25\n\nD "d" 1d\n    preds M FS, E FS\n`,
      { finishBy: FINISH_BY },
    );
    const matching = afterRemovingConstraints(schedule, "A", "E");
    assert.deepEqual(resultsOf(matching), { A: "unexplained", D: "thrown-off", E: "unexplained", M: "matches" });
    const held = compared(withoutConstraint(schedule, "A", "E"), withRecord(p6Dates(schedule), "M", { limitations: ["resource-dependent"] }));
    for (const comparisons of [matching, held]) {
      assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, []);
      assert.deepEqual(resultOf(comparisons, "E", "unexplained").throwsOff, ["D"]);
    }
  });

  test("an unexplained early date doesn't list a predecessor whose late dates another activity threw off", () => {
    const schedule = madeUp(
      `P "p" 1d\n\nA "a" 1d\n    preds P FS\n    constraint start-on-or-after 2027-01-13\n\nC "c" 1d\n    preds P FS\n    constraint finish-on-or-before 2027-01-20\n`,
      { finishBy: FINISH_BY },
    );
    const comparisons = afterRemovingConstraints(schedule, "A", "C");
    assert.deepEqual(resultsOf(comparisons), { A: "unexplained", C: "unexplained", P: "thrown-off" });
    assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, []);
    assert.deepEqual(resultOf(comparisons, "C", "unexplained").throwsOff, ["P"]);
  });

  test("an unexplained early date doesn't list a successor whose late dates alone another activity threw off", () => {
    const schedule = madeUp(
      `A "a" 1d\n    constraint start-on-or-after 2027-01-13\n\nX "x" 1d\n    preds A FS\n    constraint start-on-or-after 2027-01-20\n\nC "c" 1d\n    preds X FS\n    constraint finish-on-or-before 2027-01-29\n`,
      { finishBy: FINISH_BY },
    );
    const comparisons = afterRemovingConstraints(schedule, "A", "C");
    assert.deepEqual(resultsOf(comparisons), { A: "unexplained", C: "unexplained", X: "thrown-off" });
    assert.deepEqual(resultOf(comparisons, "X", "thrown-off").differences.map(({ date }) => date), ["lateStart", "lateFinish"]);
    assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, []);
    assert.deepEqual(resultOf(comparisons, "C", "unexplained").throwsOff, ["X"]);
  });

  test("a relationship Progress Override ignores doesn't put an activity in progress on an early list", () => {
    const schedule = madeUp(
      `A "a" 1d\n    constraint start-on-or-after 2027-01-13\n\nC "c" 1d\n    constraint start-on-or-after 2027-01-20\n\nB "b" 5d\n    preds A FS, C FF\n    progress started 2027-01-05 remaining 1d\n`,
      { finishBy: FINISH_BY, outOfSequence: "progress-override" },
    );
    const comparisons = afterRemovingConstraints(schedule, "A", "C");
    assert.deepEqual(resultsOf(comparisons), { A: "unexplained", B: "thrown-off", C: "unexplained" });
    assert.deepEqual(resultOf(comparisons, "A", "unexplained").throwsOff, []);
    assert.deepEqual(resultOf(comparisons, "C", "unexplained").throwsOff, ["B"]);
  });

  test("a difference that starts right after a stale activity is unexplained", () => {
    const schedule = madeUp(`S "s" 5d\n\nC "c" 1d\n    preds S FS\n    constraint start-on-or-after 2027-01-25\n`, { finishBy: FINISH_BY });
    const comparisons = compared(withoutConstraint(withDuration(schedule, "S", 6), "C"), p6Dates(schedule));
    assert.deepEqual(resultsOf(comparisons), { C: "unexplained", S: "stale" });
  });

  test("a deleted relationship and a shorter lag start at the successor", () => {
    const schedule = madeUp(`A "a" 5d\n\nB "b" 1d\n    preds A FS+2d\n\nC "c" 1d\n    preds B FS\n`, { finishBy: FINISH_BY });
    const records = p6Dates(schedule);
    const deleted = compared(edited(schedule, "B", (activity) => ({ ...activity, predecessors: [] })), records);
    assert.deepEqual(resultsOf(deleted), { A: "unexplained", B: "unexplained", C: "thrown-off" });
    assert.deepEqual(resultOf(deleted, "B", "unexplained").throwsOff, ["C"]);
    const shorter = compared(withPredecessor(schedule, "B", "A", "FS", 1), records);
    assert.deepEqual(resultOf(shorter, "B", "unexplained").throwsOff, ["C"]);
    assert.deepEqual(resultOf(shorter, "A", "unexplained").throwsOff, []);
  });
});
