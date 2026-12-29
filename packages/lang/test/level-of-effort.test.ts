import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { ActivityResult, Calculated } from "../src/schema/calculated.ts";
import { PROJECT, calculatedOf, withBasics, type Files } from "./helpers/project.ts";

const RETAINED = PROJECT.replace("progress-override", "retained-logic");
const FOUR_DAY = { "calendars/four.cpm": `calendar four "Mon-Thu"\n    hours-per-day 8\n    mon-thu 08:00-16:00\n` };

const calculated = (activities: string, project = PROJECT, files: Files = FOUR_DAY): Calculated => calculatedOf(withBasics({ ...files, "project.cpm": project, "activities.cpm": activities }));
const inBothSettings = (check: (project: string) => void) => [PROJECT, RETAINED].forEach(check);

type LevelOfEffort = Extract<ActivityResult, { result: "level-of-effort" }>;

function levelOfEffort({ activities }: Calculated, id = "L"): LevelOfEffort {
  const result = activities.find((activity) => activity.id === id);
  assert.ok(result?.result === "level-of-effort", `${id} is ${result?.result}`);
  return result;
}

const spoken = (at: string) => at.slice(5).replace("T", " ");

function early(c: Calculated, id = "L"): string {
  const result = levelOfEffort(c, id);
  if (result.status === "complete") return `complete ${spoken(result.actualStart)} to ${spoken(result.actualFinish)}`;
  const from = result.status === "in-progress" ? `started ${spoken(result.actualStart)}, ` : "";
  return `${from}${spoken(result.earlyStart)} to ${spoken(result.earlyFinish)}`;
}

function late(c: Calculated, id = "L"): string {
  const result = levelOfEffort(c, id);
  assert.ok(result.status !== "complete");
  return `${spoken(result.lateStart)} to ${spoken(result.lateFinish)}`;
}

const setBy = (c: Calculated, id = "L") => {
  const said = (entries: LevelOfEffort["startSetBy"] | LevelOfEffort["finishSetBy"]) => entries.map((entry) => ("activity" in entry ? `${entry.kind} ${entry.activity} ${entry.type}` : entry.kind)).join(", ");
  const { startSetBy, finishSetBy } = levelOfEffort(c, id);
  return [said(startSetBy), said(finishSetBy)];
};

const DEMO: Files = {
  "calendars/5day.cpm": `calendar 5day "Standard"\n    hours-per-day 8\n    mon-fri 07:00-11:00 12:00-16:00\n`,
};
const DEMO_PROJECT = `project "Demo"\n    id DEMO\n    start 2027-01-04\n    data-date 2027-01-04\n    calendar 5day\n    out-of-sequence retained-logic\n`;
const demo = (structure: string, crane = `L1000 "Tower crane" level-of-effort\n    preds A1000 SS, A1010 FF\n`) =>
  calculated(`A1000 "Foundations" 10d\n\nA1010 "Structure" ${structure}\n    preds A1000 FS\n\n${crane}`, DEMO_PROJECT, DEMO);

describe("AC 3 and AC 4: the demo", () => {
  test("the crane runs from the start of the foundations to the finish of the structure, 30 days", () => {
    assert.deepEqual(levelOfEffort(demo("20d"), "L1000"), {
      id: "L1000",
      result: "level-of-effort",
      status: "not-started",
      earlyStart: "2027-01-04T07:00",
      earlyFinish: "2027-02-12T16:00",
      lateStart: "2027-01-04T07:00",
      lateFinish: "2027-02-12T16:00",
      totalFloatHours: 0,
      durations: { remainingHours: 240, actualHours: 0, atCompletionHours: 240 },
      startSetBy: [{ kind: "predecessor", activity: "A1000", type: "SS" }],
      finishSetBy: [{ kind: "predecessor", activity: "A1010", type: "FF" }],
    });
  });

  test("five more days of structure stretch it five days, with no change to its lines", () => {
    const { earlyFinish, durations } = levelOfEffort(demo("25d"), "L1000") as Extract<LevelOfEffort, { status: "not-started" }>;
    assert.deepEqual([earlyFinish, durations.remainingHours], ["2027-02-19T16:00", 280]);
  });

  test("the foundations and the structure have the same results with and without it", () => {
    assert.deepEqual(demo("20d").activities.filter(({ id }) => id !== "L1000"), demo("20d", "").activities);
  });
});

describe("which end a relationship sets", () => {
  const LINKED = `A "Linked" 5d\n    constraint start-on-or-after 2027-03-08\n`;
  const asSuccessor = [
    ["FS", "03-16 08:00 to 03-16 08:00", "start"],
    ["SS", "03-09 08:00 to 03-09 08:00", "start"],
    ["FF", "03-01 08:00 to 03-15 16:00", "finish"],
    ["SF", "03-01 08:00 to 03-08 16:00", "finish"],
  ] as const;
  for (const [type, dates, end] of asSuccessor) {
    test(`as the successor, ${type}+1d sets its ${end}, one day after the linked date`, () => {
      const c = calculated(`${LINKED}\nL "Supervision" level-of-effort\n    preds A ${type}+1d\n`);
      assert.equal(early(c), dates);
      assert.deepEqual(setBy(c), end === "start" ? [`predecessor A ${type}`, "own-start"] : ["data-date", `predecessor A ${type}`]);
    });
  }

  const asPredecessor = [
    ["FS", "03-01 08:00 to 03-04 16:00", "finish"],
    ["SS", "03-05 08:00 to 03-05 08:00", "start"],
    ["FF", "03-01 08:00 to 03-11 16:00", "finish"],
    ["SF", "03-12 08:00 to 03-12 08:00", "start"],
  ] as const;
  for (const [type, dates, end] of asPredecessor) {
    test(`as the predecessor, ${type}+1d sets its ${end}, one day before the linked date`, () => {
      const c = calculated(`${LINKED}    preds L ${type}+1d\n\nL "Supervision" level-of-effort\n`);
      assert.equal(early(c), dates);
      assert.deepEqual(setBy(c), end === "start" ? [`successor A ${type}`, "own-start"] : ["data-date", `successor A ${type}`]);
    });
  }

  test("the lag is counted on the project's lag calendar, in both directions", () => {
    const FRIDAY = `A "Friday" 1d\n    calendar four\n    constraint start-on-or-after 2027-03-04\n`;
    const lagOn = (lagCalendar: string, activities: string) => early(calculated(activities, `${PROJECT}    lag-calendar ${lagCalendar}\n`));
    const after = `${FRIDAY}\nL "Supervision" level-of-effort\n    preds A FF+1d\n`;
    assert.equal(lagOn("predecessor", after), "03-01 08:00 to 03-08 16:00");
    assert.equal(lagOn("successor", after), "03-01 08:00 to 03-05 16:00");
    const before = `A "Monday" 1d\n    calendar four\n    constraint start-on-or-after 2027-03-08\n    preds L SS+1d\n\nL "Supervision" level-of-effort\n`;
    assert.equal(lagOn("predecessor", before), "03-05 08:00 to 03-05 08:00");
    assert.equal(lagOn("successor", before), "03-04 08:00 to 03-04 08:00");
  });
});

const DONE = `D "Done" 10d\n    progress complete 2027-02-15 2027-02-26\n`;
const WORK = `A "First" 5d\n\nB "Second" 10d\n    preds A FS\n\nZ "Long" 20d\n`;

describe("status and early dates", () => {
  test("rule 1: an actual date is used where that end of the linked activity has one, and an early date where it doesn't", () => {
    const c = calculated(`A "Begun" 5d\n    progress started 2027-02-24 remaining 3d\n\nL "Supervision" level-of-effort\n    preds A SS, A FF\n`);
    assert.equal(early(c), "started 02-24 08:00, 03-01 08:00 to 03-03 16:00");
    assert.deepEqual(levelOfEffort(c).durations, { remainingHours: 24, actualHours: 24, atCompletionHours: 48 });
  });

  test("rule 2: the earliest start is used, then the typed start, then the data date", () => {
    assert.equal(early(calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds B SS, A SS, B FF\n`)), "03-01 08:00 to 03-19 16:00");
    const typed = calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds B FF\n    progress started 2027-02-22\n`);
    assert.equal(early(typed), "started 02-22 08:00, 03-01 08:00 to 03-19 16:00");
    assert.deepEqual(setBy(typed), ["typed", "predecessor B FF"]);
    const neither = calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds B FF\n`);
    assert.equal(early(neither), "03-01 08:00 to 03-19 16:00");
    assert.deepEqual(setBy(neither), ["data-date", "predecessor B FF"]);
  });

  test("rule 2: a relationship to its start beats a typed start", () => {
    const c = calculated(`${DONE}\n${WORK}\nL "Supervision" level-of-effort\n    preds D SS, B FF\n    progress started 2027-02-22\n`);
    assert.equal(early(c), "started 02-15 08:00, 03-01 08:00 to 03-19 16:00");
    assert.deepEqual(setBy(c), ["predecessor D SS", "predecessor B FF"]);
    assert.equal(early(calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A SS, B FF\n    progress started 2027-02-22\n`)), "03-01 08:00 to 03-19 16:00");
  });

  test("rule 3: the actual start is exactly the linked date, even at the end of a workday", () => {
    assert.equal(early(calculated(`${DONE}\n${WORK}\nL "Supervision" level-of-effort\n    preds D FS, B FF\n`)), "started 02-26 16:00, 03-01 08:00 to 03-19 16:00");
  });

  test("rule 3: a start exactly at the data date hasn't started", () => {
    const at8 = PROJECT.replace("data-date 2027-03-01", "data-date 2027-03-01 08:00");
    assert.equal(levelOfEffort(calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A SS, B FF\n`, at8)).status, "not-started");
  });

  test("rule 4: the latest finish is used", () => {
    const c = calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A SS, B FF, A FF\n`);
    assert.equal(early(c), "03-01 08:00 to 03-19 16:00");
    assert.deepEqual(setBy(c), ["predecessor A SS", "predecessor B FF"]);
  });

  test("rule 5: it's complete when it has started and every relationship to its finish is before the data date", () => {
    const c = calculated(`${DONE}\nL "Supervision" level-of-effort\n    preds D SS, D FF\n`);
    assert.deepEqual(levelOfEffort(c), {
      id: "L",
      result: "level-of-effort",
      status: "complete",
      actualStart: "2027-02-15T08:00",
      actualFinish: "2027-02-26T16:00",
      durations: { remainingHours: 0, actualHours: 80, atCompletionHours: 80 },
      startSetBy: [{ kind: "predecessor", activity: "D", type: "SS" }],
      finishSetBy: [{ kind: "predecessor", activity: "D", type: "FF" }],
    });
  });

  test("rule 5: it isn't complete while one relationship to its finish is still open, or while it has none", () => {
    assert.equal(early(calculated(`${DONE}\n${WORK}\nL "Supervision" level-of-effort\n    preds D SS, D FF, A FF\n`)), "started 02-15 08:00, 03-01 08:00 to 03-05 16:00");
    const none = calculated(`${DONE}\nL "Supervision" level-of-effort\n    preds D SS\n`);
    assert.equal(early(none), "started 02-15 08:00, 03-01 08:00 to 03-01 08:00");
    assert.deepEqual(setBy(none), ["predecessor D SS", "own-start"]);
  });

  test("rule 5: a finish exactly at the data date isn't before it", () => {
    const at16 = PROJECT.replace("data-date 2027-03-01", "data-date 2027-02-26 16:00");
    assert.equal(levelOfEffort(calculated(`${DONE}\nL "Supervision" level-of-effort\n    preds D SS, D FF\n`, at16)).status, "in-progress");
  });

  test("rule 5: complete with a finish before its start, it finishes when it started", () => {
    const c = calculated(`${DONE}\nE "Done sooner" 3d\n    progress complete 2027-02-15 2027-02-17\n\nL "Supervision" level-of-effort\n    preds D FS, E FF\n`);
    assert.equal(early(c), "complete 02-26 16:00 to 02-26 16:00");
    assert.deepEqual(setBy(c), ["predecessor D FS", "own-start"]);
  });

  test("rule 5: complete with nothing to set its start, both dates are the first work time from the data date", () => {
    const c = calculated(`${DONE}\nL "Supervision" level-of-effort\n    preds D FF\n`);
    assert.equal(early(c), "complete 03-01 08:00 to 03-01 08:00");
    assert.deepEqual(setBy(c), ["data-date", "own-start"]);
  });

  test("rule 5: a typed start before the data date counts as started, and one after it keeps the level of effort open", () => {
    assert.equal(early(calculated(`${DONE}\nL "Supervision" level-of-effort\n    preds D FF\n    progress started 2027-02-16\n`)), "complete 02-16 08:00 to 02-26 16:00");
    assert.equal(early(calculated(`${DONE}\nL "Supervision" level-of-effort\n    preds D FF\n    progress started 2027-03-02\n`)), "03-02 08:00 to 03-02 08:00");
  });

  test("rule 5: finished work alone doesn't complete one whose start hasn't come", () => {
    const c = calculated(`${DONE}\n${WORK}\nL "Supervision" level-of-effort\n    preds B SS, D FF\n`);
    assert.equal(early(c), "03-08 08:00 to 03-08 08:00");
    assert.deepEqual(setBy(c), ["predecessor B SS", "own-start"]);
  });

  test("rule 6: the early start moves to the first work time on its own calendar", () => {
    const c = calculated(`A "Friday and Monday" 2d\n    constraint start-on-or-after 2027-03-05\n\nL "Supervision" level-of-effort\n    preds A SS, A FF\n    calendar four\n`);
    assert.equal(early(c), "03-08 08:00 to 03-08 16:00");
    assert.equal(levelOfEffort(c).durations.remainingHours, 8);
  });

  test("rule 7: the early finish moves back to the end of work on its own calendar, never before the early start", () => {
    const toFriday = calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A SS, A FF\n    calendar four\n`);
    assert.equal(early(toFriday), "03-01 08:00 to 03-04 16:00");
    assert.deepEqual(setBy(toFriday), ["predecessor A SS", "predecessor A FF"]);
    const backwards = calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds B SS, A FF\n`);
    assert.equal(early(backwards), "03-08 08:00 to 03-08 08:00");
    assert.deepEqual(setBy(backwards), ["predecessor B SS", "own-start"]);
  });

  test("one typed complete keeps its typed dates, whatever it's linked to", () => {
    const c = calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A SS, B FF\n    progress complete 2027-02-16 2027-02-18\n`);
    assert.equal(early(c), "complete 02-16 08:00 to 02-18 16:00");
    assert.deepEqual(setBy(c), ["typed", "typed"]);
    assert.deepEqual(levelOfEffort(c).durations, { remainingHours: 0, actualHours: 24, atCompletionHours: 24 });
  });
});

describe("late dates and float", () => {
  const SPAN = `L "Supervision" level-of-effort\n    preds A SS, B FF\n`;

  test("rule 1: with no actual date, the linked late dates are used", () => {
    const c = calculated(`${WORK}\n${SPAN}`);
    assert.equal(late(c), "03-08 08:00 to 03-26 16:00");
    assert.equal((levelOfEffort(c) as Extract<LevelOfEffort, { status: "not-started" }>).totalFloatHours, 40);
  });

  test("rule 1: an actual finish is used as it is, in both out-of-sequence settings", () => {
    inBothSettings((project) => assert.equal(late(calculated(`${DONE}\n${WORK}\nL "Supervision" level-of-effort\n    preds B SS, D FF\n`, project)), "02-26 16:00 to 02-26 16:00"));
  });

  const BEGUN = `A "Begun" 5d\n    progress started 2027-02-24 remaining 3d\n\nB "Second" 10d\n    preds A FS\n\nZ "Long" 20d\n`;
  test("rule 1: an actual start is used as it is in Progress Override, for work in progress and complete", () => {
    assert.equal(late(calculated(`${BEGUN}\n${SPAN}`)), "02-24 08:00 to 03-26 16:00");
    assert.equal(late(calculated(`${DONE}\n${WORK}\nL "Supervision" level-of-effort\n    preds D SS, B FF\n`)), "02-15 08:00 to 03-26 16:00");
  });

  test("rule 1: in Retained Logic, work in progress gives the late start of what's left of it", () => {
    assert.equal(late(calculated(`${BEGUN}\n${SPAN}`, RETAINED)), "03-10 08:00 to 03-26 16:00");
  });

  const afterDone = (done: string, link: string) => calculated(`${done}\nB "Second" 10d\n    preds D ${link}\n\nZ "Long" 20d\n\nL "Supervision" level-of-effort\n    preds D SS, B FF\n`, RETAINED);
  test("rule 1: in Retained Logic, complete work gives the earliest late date its successors allow", () => {
    assert.equal(late(afterDone(DONE, "FS")), "03-15 08:00 to 03-26 16:00");
    const two = calculated(`${DONE}\nB "Second" 10d\n    preds D FS\n\nC "Sooner" 15d\n    preds D FS\n\nZ "Long" 20d\n\nL "Supervision" level-of-effort\n    preds D SS, B FF\n`, RETAINED);
    assert.equal(late(two), "03-08 08:00 to 03-26 16:00");
  });

  test("rule 1: that passes through other complete work, and ignores levels of effort", () => {
    const c = calculated(
      `${DONE}\nE "Done next" 1d\n    preds D FS\n    progress complete 2027-02-26 2027-02-26\n\nB "Second" 10d\n    preds E FS\n\nZ "Long" 20d\n\nM "Other crane" level-of-effort\n    preds D FS\n    progress complete 2027-02-16 2027-02-17\n\nL "Supervision" level-of-effort\n    preds D SS, B FF\n`,
      RETAINED,
    );
    assert.equal(late(c), "03-15 08:00 to 03-26 16:00");
  });

  test("rule 1: the lag after complete work is what's left of it after the data date, and never a lead", () => {
    assert.equal(late(afterDone(DONE, "FS+5d")), "03-08 08:00 to 03-26 16:00");
    const aWeekAgo = `D "Done" 5d\n    progress complete 2027-02-15 2027-02-19\n`;
    assert.equal(late(afterDone(aWeekAgo, "FS+7d")), "03-11 08:00 to 03-26 16:00");
    assert.equal(late(afterDone(aWeekAgo, "FS+5d")), "03-15 08:00 to 03-26 16:00");
    assert.equal(late(afterDone(DONE, "FS-2d")), "03-15 08:00 to 03-26 16:00");
  });

  test("rule 1: the level of effort's own lag from complete work stays the full lag", () => {
    const c = calculated(`${DONE}\nB "Second" 10d\n    preds D FS\n\nZ "Long" 20d\n\nL "Supervision" level-of-effort\n    preds D SS+2d, B FF\n`, RETAINED);
    assert.equal(late(c), "03-17 08:00 to 03-26 16:00");
  });

  test("rule 1: with nothing after it, complete work gives the project finish, or the finish-by date", () => {
    const last = `${DONE}\n${WORK}\nL "Supervision" level-of-effort\n    preds D SS, B FF\n`;
    assert.equal(late(calculated(last, RETAINED)), "03-26 16:00 to 03-26 16:00");
    assert.equal(late(calculated(last, `${RETAINED}    finish-by 2027-03-31\n`)), "03-31 16:00 to 03-31 16:00");
  });

  test("rule 2: the late finish is the latest linked one, but no later than the project finish or the finish-by date", () => {
    assert.equal(late(calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A SS, A FF, B FF\n`)), "03-08 08:00 to 03-26 16:00");
    assert.equal(late(calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A SS, B FF+10d\n`)), "03-08 08:00 to 03-26 16:00");
    assert.equal(late(calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A SS, B FF+10d\n`, `${PROJECT}    finish-by 2027-03-31\n`)), "03-11 08:00 to 03-31 16:00");
  });

  test("rule 2: with no relationship to its finish it's the project's date, moved back to the end of work on its own calendar", () => {
    assert.equal(late(calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A SS\n    calendar four\n`)), "03-08 08:00 to 03-25 16:00");
  });

  test("rule 3: the late start is the earliest linked one, moved to the next work time, and never after the late finish", () => {
    assert.equal(late(calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A FS, B SS, B FF\n`)), "03-15 08:00 to 03-26 16:00");
    assert.equal(late(calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds B SS, A FF\n`)), "03-12 16:00 to 03-12 16:00");
  });

  test("rule 3: with no relationship to its start, it equals the late finish", () => {
    assert.equal(late(calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A FF\n`)), "03-12 16:00 to 03-12 16:00");
    assert.equal(late(calculated(`${WORK}\nL "Supervision" level-of-effort\n`)), "03-26 16:00 to 03-26 16:00");
  });

  test("rule 4 and AC 7: total float follows the project's setting, on the level of effort's own calendar", () => {
    const float = (setting: string) => {
      const result = levelOfEffort(calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A SS, Z FF\n    calendar four\n`, `${PROJECT}    total-float ${setting}\n`));
      assert.ok(result.status !== "complete");
      return result.totalFloatHours;
    };
    assert.deepEqual([float("start"), float("finish"), float("smallest")], [32, 0, 0]);
  });

  test("rule 5: it has no critical flag and no free float", () => {
    const result = levelOfEffort(calculated(`${WORK}\n${SPAN}`));
    assert.equal("critical" in result || "freeFloatHours" in result, false);
  });

  test("with all other work complete, the data date takes the project finish's place, and the project finish stays empty", () => {
    inBothSettings((project) => {
      const c = calculated(`${DONE}\nL "Supervision" level-of-effort\n    preds D SS\n`, project);
      assert.equal(late(c), project === RETAINED ? "02-26 16:00 to 02-26 16:00" : "02-15 08:00 to 02-26 16:00");
      assert.equal(c.project.finish, undefined);
    });
  });
});

describe("AC 9: a level of effort linked to a level of effort", () => {
  const first = `L1 "First" level-of-effort\n    preds A SS, A FF\n`;

  test("two: early dates pass to the successor, and late dates to the predecessor", () => {
    const c = calculated(`${WORK}\n${first}\nL2 "Second" level-of-effort\n    preds L1 SS, L1 FF, B FF\n`);
    assert.deepEqual([early(c, "L1"), early(c, "L2")], ["03-01 08:00 to 03-05 16:00", "03-01 08:00 to 03-19 16:00"]);
    assert.deepEqual([late(c, "L1"), late(c, "L2")], ["03-08 08:00 to 03-26 16:00", "03-26 16:00 to 03-26 16:00"]);
    assert.deepEqual(setBy(c, "L2"), ["predecessor L1 SS", "predecessor B FF"]);
    assert.deepEqual(setBy(c, "L1"), ["predecessor A SS", "predecessor A FF"]);
  });

  test("a chain of three passes them all the way along, with their lags, listed in any order", () => {
    const parts = [first, `L2 "Second" level-of-effort\n    preds L1 SS+1d, L1 FF+1d\n`, `L3 "Third" level-of-effort\n    preds L2 SS+1d, L2 FF+1d, Z SS, Z FF\n`];
    for (const listed of [parts, [...parts].reverse()]) {
      const c = calculated(`${WORK}\n${listed.join("\n")}`);
      assert.deepEqual(["L1", "L2", "L3"].map((id) => early(c, id)), ["03-01 08:00 to 03-05 16:00", "03-02 08:00 to 03-08 16:00", "03-01 08:00 to 03-26 16:00"]);
      assert.deepEqual(["L1", "L2", "L3"].map((id) => late(c, id)), ["02-25 08:00 to 03-24 16:00", "02-26 08:00 to 03-25 16:00", "03-01 08:00 to 03-26 16:00"]);
    }
  });

  test("a started successor passes back its actual start, in both settings", () => {
    inBothSettings((project) => {
      const c = calculated(`${DONE}\n${WORK}\n${first}\nL2 "Begun" level-of-effort\n    preds L1 SS, D SS, B FF\n`, project);
      assert.equal(early(c, "L2"), "started 02-15 08:00, 03-01 08:00 to 03-19 16:00");
      assert.equal(late(c, "L1"), "02-15 08:00 to 03-12 16:00");
    });
  });

  test("a complete successor passes back its actual dates in Progress Override, and nothing in Retained Logic", () => {
    const activities = `${WORK}\nL1 "First" level-of-effort\n    preds B SS, A FF\n\nL2 "Over" level-of-effort\n    preds L1 SS, L1 FF\n    progress complete 2027-02-15 2027-02-19\n\nL3 "Only before L4" level-of-effort\n    preds A SS\n\nL4 "Over too" level-of-effort\n    preds L3 FF\n    progress complete 2027-02-15 2027-02-19\n`;
    assert.deepEqual(["L1", "L3"].map((id) => late(calculated(activities), id)), ["02-15 08:00 to 03-12 16:00", "02-19 16:00 to 02-19 16:00"]);
    assert.deepEqual(["L1", "L3"].map((id) => late(calculated(activities, RETAINED), id)), ["03-12 16:00 to 03-12 16:00", "03-08 08:00 to 03-26 16:00"]);
  });

  test("a complete predecessor passes on its actual dates", () => {
    const c = calculated(`${WORK}\nL1 "Over" level-of-effort\n    progress complete 2027-02-15 2027-02-19\n\nL2 "After" level-of-effort\n    preds L1 SS, A FF\n`);
    assert.equal(early(c, "L2"), "started 02-15 08:00, 03-01 08:00 to 03-05 16:00");
  });
});

describe("AC 13: what sets each end", () => {
  test("tied relationships are all listed: predecessors first, then successors, each by Activity ID and then FS, SS, FF, SF", () => {
    const c = calculated(
      `C "Later" 1d\n    preds A FS\n\nA "First" 5d\n\nB "Second" 5d\n    preds A FS, L SS\n\nY "Third" 5d\n    preds L SS, L SF-5d, A FS\n\nL "Supervision" level-of-effort\n    preds C SS, A FS, A SS+5d\n`,
      `${PROJECT}    lag-calendar predecessor\n`,
    );
    assert.equal(early(c), "03-08 08:00 to 03-08 08:00");
    assert.deepEqual(setBy(c), ["predecessor A FS, predecessor A SS, predecessor C SS, successor B SS, successor Y SS", "own-start"]);
  });

  test("finishes tie at the same work time, and own-start is listed alone even when a relationship gave an earlier finish", () => {
    const tied = calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A SS, A FF, B SF\n`);
    assert.deepEqual(setBy(tied), ["predecessor A SS", "predecessor A FF, predecessor B SF"]);
    assert.deepEqual(setBy(calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds B SS, A FF-2d\n`)), ["predecessor B SS", "own-start"]);
  });
});

describe("AC 15: the project finish and the critical path have no level of effort", () => {
  test("one that runs past the last work doesn't move the project finish", () => {
    const without = calculated(WORK);
    const c = calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A SS, Z FF+10d\n`);
    assert.equal(early(c), "03-01 08:00 to 04-09 16:00");
    assert.equal(late(c), "03-08 08:00 to 03-26 16:00");
    assert.deepEqual([c.project, c.criticalPath], [without.project, without.criticalPath]);
  });

  test("one at -10d of total float isn't critical", () => {
    const c = calculated(`${WORK}\nL "Supervision" level-of-effort\n    preds A SS, Z FF+10d\n`);
    const result = levelOfEffort(c);
    assert.ok(result.status !== "complete");
    assert.equal(result.totalFloatHours, -80);
    assert.deepEqual(c.criticalPath, ["Z"]);
  });
});

test("when a setting stops the calculation, one typed complete keeps its result and any other is not calculated", () => {
  const c = calculated(`${DONE}\nL "Open" level-of-effort\n    preds D SS, D FF\n\nM "Over" level-of-effort\n    progress complete 2027-02-15 2027-02-16\n`, PROJECT.replace("progress-override", "actual-dates"));
  assert.equal(c.calculated, false);
  assert.deepEqual(c.activities.find(({ id }) => id === "L"), { id: "L", result: "not-calculated" });
  assert.equal(early(c, "M"), "complete 02-15 08:00 to 02-16 16:00");
});
