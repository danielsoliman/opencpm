import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { localDateTimeSchema, type Schedule } from "@opencpm/lang";
import { compareWithP6 } from "../src/compare/compareWithP6.ts";
import type { StoredDurations } from "../src/read.ts";
import { activity, p6, read, wbs } from "./p6File.ts";
import { edited, madeUp, p6Dates, resultOf, resultsOf, withConstraint, withRecord, withRemaining, type P6Records } from "./p6Dates.ts";

const compared = (schedule: Schedule, records: P6Records) => compareWithP6({ schedule, activities: records });

const update = () =>
  madeUp(
    `A "a" 5d\n    progress started 2027-01-06 remaining 3d\n\nB "b" 2d\n    preds A FS\n\nM "m" milestone finish\n    preds B FS\n\nZ "z" 4d\n    progress complete 2027-01-05 2027-01-08\n`,
  );

const changed = (records: P6Records, id: string, durations: StoredDurations) => withRecord(records, id, { durations: { ...records.get(id)?.durations, ...durations } });

const ALL_MATCH = { A: "matches", B: "matches", M: "matches", Z: "not-compared" };

describe("AC 21: the P6 check compares Remaining and At Completion", () => {
  test("P6's own durations match", () => {
    const records = p6Dates(update());
    assert.deepEqual(records.get("A")?.durations, { remaining: 1440, atCompletion: 2880 });
    assert.deepEqual(resultsOf(compared(update(), records)), ALL_MATCH);
  });

  test("right dates and a wrong At Completion are unexplained, and throw off nothing", () => {
    const comparisons = compared(update(), changed(p6Dates(update()), "A", { atCompletion: 2400 }));
    assert.deepEqual(resultsOf(comparisons), { ...ALL_MATCH, A: "unexplained" });
    assert.deepEqual(resultOf(comparisons, "A", "unexplained"), { id: "A", result: "unexplained", differences: [{ duration: "atCompletion", p6: 2400, opencpm: 2880 }], throwsOff: [] });
  });

  test("right dates and a wrong Remaining are unexplained, in progress or not started", () => {
    const records = changed(changed(p6Dates(update()), "A", { remaining: 960 }), "B", { remaining: 480 });
    const comparisons = compared(update(), records);
    assert.deepEqual(resultsOf(comparisons), { ...ALL_MATCH, A: "unexplained", B: "unexplained" });
    assert.deepEqual(resultOf(comparisons, "A", "unexplained").differences, [{ duration: "remaining", p6: 960, opencpm: 1440 }]);
    assert.deepEqual(resultOf(comparisons, "B", "unexplained").differences, [{ duration: "remaining", p6: 480, opencpm: 960 }]);
  });

  test("an actual start changed without F9 shows up through At Completion, on the activity it was changed on", () => {
    const records = p6Dates(update());
    const schedule = edited(update(), "A", (activity) => {
      assert.ok(activity.kind === "activity" && activity.progress.status === "in-progress");
      return { ...activity, progress: { ...activity.progress, actualStart: localDateTimeSchema.parse("2027-01-07T08:00") } };
    });
    const comparisons = compared(schedule, records);
    assert.deepEqual(resultsOf(comparisons), { ...ALL_MATCH, A: "unexplained" });
    assert.deepEqual(resultOf(comparisons, "A", "unexplained").differences, [{ duration: "atCompletion", p6: 2880, opencpm: 2400 }]);
  });

  test("half a minute off is rounding; more is a difference", () => {
    const records = p6Dates(update());
    for (const off of [-0.5, 0.5]) assert.deepEqual(resultsOf(compared(update(), changed(records, "A", { remaining: 1440 + off, atCompletion: 2880 + off }))), ALL_MATCH);
    for (const off of [-0.51, 0.51]) {
      const { differences } = resultOf(compared(update(), changed(records, "A", { remaining: 1440 + off, atCompletion: 2880 + off })), "A", "unexplained");
      assert.deepEqual(differences.map(({ duration }) => duration), ["remaining", "atCompletion"]);
    }
  });

  test("half a minute off in a P6 file is still a match", () => {
    const at = (atCompletion: string) => {
      const dates = { EarlyStartDate: "2027-03-01T08:00:00", EarlyFinishDate: "2027-03-02T08:07:00", LateStartDate: "2027-03-01T08:00:00", LateFinishDate: "2027-03-02T08:07:00" };
      const a1 = activity("A1", { PlannedDuration: "8.1167", RemainingDuration: "8.1167", AtCompletionDuration: atCompletion, ...dates });
      return compareWithP6(read(p6({ inside: wbs("100", "SITE", "Sitework") + a1 }))).map(({ result }) => result);
    };
    assert.deepEqual([at("8.125"), at("8.1083"), at("8.1333")], [["matches"], ["unexplained"], ["unexplained"]]);
  });

  test("At Completion also matches the work time from start to finish, which P6 Professional stores", () => {
    const interrupted = madeUp(`P "p" 4d\n\nA "a" 5d\n    progress started 2027-01-06 remaining 3d\n    preds P FS\n\nB "b" 2d\n    preds P FS\n`);
    const records = p6Dates(interrupted);
    const FROM_JAN_6_TO_JAN_19 = 10 * 480;
    assert.deepEqual(records.get("A")?.stored.earlyFinish, "2027-01-19T17:00");
    assert.deepEqual(records.get("A")?.durations.atCompletion, 6 * 480);
    const at = (atCompletion: number) => resultsOf(compared(interrupted, changed(records, "A", { atCompletion })))["A"];
    assert.deepEqual([at(FROM_JAN_6_TO_JAN_19), at(FROM_JAN_6_TO_JAN_19 + 0.5), at(FROM_JAN_6_TO_JAN_19 - 480)], ["matches", "matches", "unexplained"]);
  });

  test("one whose dates differ too lists its dates, then its durations", () => {
    const schedule = madeUp(`B "b" 2d\n\nC "c" 1d\n    preds B FS\n`, { finishBy: "2027-02-26" });
    const records = p6Dates(withConstraint(schedule, "B", "start-on-or-after", "2027-01-13T08:00"));
    const comparisons = compared(schedule, changed(changed(records, "B", { atCompletion: 480 }), "C", { atCompletion: 960 }));
    const b = resultOf(comparisons, "B", "unexplained");
    const c = resultOf(comparisons, "C", "thrown-off");
    assert.deepEqual(b.differences.map(({ date, duration }) => date ?? duration), ["earlyStart", "earlyFinish", "atCompletion"]);
    assert.deepEqual(c.differences.map(({ date, duration }) => date ?? duration), ["earlyStart", "earlyFinish", "atCompletion"]);
    assert.deepEqual(b.throwsOff, ["C"]);
  });
});

describe("what the check doesn't compare durations on", () => {
  const WRONG = { remaining: 1, atCompletion: 1 };

  test("a milestone or a complete activity", () => {
    const records = p6Dates(update());
    assert.deepEqual(resultsOf(compared(update(), changed(changed(records, "M", WRONG), "Z", WRONG))), ALL_MATCH);
  });

  test("a stale activity, whose conflict already says so, or a held one", () => {
    const records = changed(changed(p6Dates(update()), "A", WRONG), "B", WRONG);
    assert.deepEqual(resultsOf(compared(withRemaining(update(), "A", 2), withRecord(records, "B", { limitations: ["resource-dependent"] }))), { ...ALL_MATCH, A: "stale", B: "not-compared" });
  });

  test("an activity whose read has no durations, or one of them missing or undefined", () => {
    const schedule = update();
    const records = p6Dates(schedule);
    const withDurationsOf = (durations: object | undefined) => new Map([...records].map(([id, { limitations, stored }]) => [id, { limitations, stored, ...(durations && { durations }) }]));
    for (const durations of [undefined, {}, { remaining: undefined, atCompletion: undefined }]) {
      assert.deepEqual(resultsOf(compareWithP6({ schedule, activities: withDurationsOf(durations) })), ALL_MATCH);
    }
    const { differences } = resultOf(compared(schedule, withRecord(records, "A", { durations: { remaining: 960 } })), "A", "unexplained");
    assert.deepEqual(differences, [{ duration: "remaining", p6: 960, opencpm: 1440 }]);
  });
});
