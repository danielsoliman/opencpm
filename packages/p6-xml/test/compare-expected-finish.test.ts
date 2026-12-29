import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { localDateTimeSchema, type Schedule } from "@opencpm/lang";
import { compareWithP6, type P6Comparison } from "../src/compare/compareWithP6.ts";
import type { StoredDates, StoredDurations } from "../src/read.ts";
import { loadCpm } from "./fixtures.ts";
import ANSWERS from "./ff-past-expected-finish.json" with { type: "json" };
import { edited, madeUp, p6Dates, resultOf, resultsOf, withConstraint, withDuration, withPredecessor, withRecord, type P6Records } from "./p6Dates.ts";

const compared = (schedule: Schedule, records: P6Records) => compareWithP6({ schedule, activities: records });
const conflictsOf = (comparisons: readonly P6Comparison[], id: string) => resultOf(comparisons, id, "stale").conflicts;
const at = (date: string) => localDateTimeSchema.parse(date);

const withExpectedFinish = (schedule: Schedule, id: string, date: string): Schedule =>
  edited(schedule, id, (activity) => {
    assert.ok(activity.kind !== "level-of-effort" && activity.progress.status !== "complete");
    const expectedFinish = at(date);
    if (activity.kind === "milestone") return { ...activity, progress: { status: "not-started", expectedFinish } };
    const { progress } = activity;
    return { ...activity, progress: progress.status === "in-progress" ? { status: progress.status, actualStart: progress.actualStart, expectedFinish } : { status: progress.status, expectedFinish } };
  });

const withStored = (records: P6Records, id: string, dates: StoredDates) => withRecord(records, id, { stored: { ...records.get(id)?.stored, ...dates } });

function onlyStale(comparisons: readonly P6Comparison[], id: string, conflicts: readonly unknown[]) {
  assert.deepEqual(conflictsOf(comparisons, id), conflicts);
  const others = comparisons.filter((comparison) => comparison.id !== id && !(comparison.result === "not-compared" && comparison.reason.kind === "complete"));
  assert.deepEqual([...new Set(others.map(({ result }) => result))], ["matches"]);
}

const moved = (date: string) => ({ kind: "expected-finish", expectedFinish: date });

const STARTED = `P "p" 1d\n\nX "x" 5d\n    progress started 2027-01-06 expected-finish 2027-01-15\n\nN "n" 2d\n    preds X FS\n\nZ "z" 40d\n`;
const NOT_STARTED = `P "p" 1d\n\nX "x" 2d\n    preds P FS\n    expected-finish 2027-01-15\n\nN "n" 2d\n    preds X FS\n\nZ "z" 40d\n`;
const FF_PAST = `P "p" 12d\n\nX "x" 2d\n    preds P FF\n    expected-finish 2027-01-15\n\nN "n" 2d\n    preds X FS\n\nZ "z" 40d\n`;
const MILESTONE = `P "p" 1d\n\nX "x" milestone finish\n    preds P FS\n    expected-finish 2027-01-15\n\nN "n" 2d\n    preds X FS\n\nZ "z" 40d\n`;

describe("AC 20, step 1: P6's late dates don't span the remaining duration in the file", () => {
  for (const [name, text] of Object.entries({ "in progress": STARTED, "not started": NOT_STARTED })) {
    test(`${name}, it's stale with both durations, and every other activity matches`, () => {
      const schedule = madeUp(text);
      const records = p6Dates(schedule);
      const p6Minutes = records.get("X")!.durations.remaining!;
      onlyStale(compared(schedule, withRecord(records, "X", { durations: { remaining: p6Minutes + 480 } })), "X", [{ kind: "duration", scheduleMinutes: p6Minutes + 480, p6Minutes }]);
    });
  }

  test("a date that was moved too isn't listed beside the duration", () => {
    const schedule = madeUp(STARTED);
    const records = withRecord(p6Dates(schedule), "X", { durations: { remaining: 480 } });
    assert.deepEqual(conflictsOf(compared(withExpectedFinish(schedule, "X", "2027-01-22T17:00"), records), "X"), [{ kind: "duration", scheduleMinutes: 480, p6Minutes: 2400 }]);
  });

  test("half a minute off in the file is rounding, and with no durations the step is skipped", () => {
    const schedule = madeUp(STARTED);
    for (const durations of [{ remaining: 2400.4 }, {}] satisfies StoredDurations[]) {
      assert.equal(resultOf(compared(schedule, withRecord(p6Dates(schedule), "X", { durations })), "X", "matches").id, "X");
    }
  });

  test("the duration on the first line of one that hasn't started doesn't count", () => {
    const schedule = madeUp(NOT_STARTED);
    assert.deepEqual(resultsOf(compared(withDuration(schedule, "X", 9), p6Dates(schedule))), { P: "matches", X: "matches", N: "matches", Z: "matches" });
  });
});

const PAST = { kind: "logic-past-expected-finish" };

describe("AC 20, step 2: an FF or SF needs a finish later than the expected finish", () => {
  const LEFT = ["3d", "5d", "10d"].flatMap((left) => ["A", "B"].map((copy) => ({ left, copy })));
  const HELD = LEFT.flatMap(({ left, copy }) => [
    { id: `I${left.slice(0, -1)}${copy}`, header: '"In progress" 12d', progress: "    progress started 2027-03-01 expected-finish 2027-03-12\n" },
    { id: `N${left.slice(0, -1)}${copy}`, header: `"Not started" ${left}`, progress: "    expected-finish 2027-03-12\n" },
  ]);
  const IDS = ["PFF", ...HELD.map(({ id }) => id)];
  const ACTIVITIES = [
    'M0 "Notice to Proceed" milestone start\n    progress complete 2027-03-01\n',
    'PFF "Predecessor" 9d\n    preds M0 FS\n',
    ...HELD.map(({ id, header, progress }) => `${id} ${header}\n    preds M0 FS, PFF FF\n${progress}`),
    ...IDS.map((id) => `S-${id} "Successor" 1d\n    preds ${id} FS\n`),
    `M9 "Complete" milestone finish\n    preds ${IDS.map((id) => `S-${id} FS`).join(", ")}\n`,
  ].join("\n");
  const answered = (outOfSequence: string) =>
    loadCpm({
      "project.cpm": `project "Made up"\n    id MADE-UP\n    start 2027-03-01\n    data-date 2027-03-08\n    calendar 5day\n    out-of-sequence ${outOfSequence}\n`,
      "5day.cpm": 'calendar 5day "Five day"\n    hours-per-day 8\n    mon-fri 07:00-11:00 12:00-16:00\n    holiday 2027-03-18\n',
      "activities.cpm": ACTIVITIES,
    });

  type Stored = Partial<Record<"earlyStart" | "earlyFinish" | "lateStart" | "lateFinish", string>> & StoredDurations;
  function recordsOf(schedule: Schedule, answers: Record<string, Stored>): P6Records {
    return new Map(
      schedule.activities.map(({ id }) => {
        const { remaining, atCompletion, ...dates } = answers[id] ?? {};
        const durations = { ...(remaining !== undefined && { remaining }), ...(atCompletion !== undefined && { atCompletion }) };
        return [id, { limitations: [], stored: Object.fromEntries(Object.entries(dates).map(([name, date]) => [name, at(date)])), durations }];
      }),
    );
  }

  for (const [outOfSequence, calculations] of Object.entries(ANSWERS)) {
    for (const [calculation, answers] of Object.entries(calculations)) {
      test(`Primavera Cloud's ${calculation} under ${outOfSequence}, with 3, 5 and 10 days left before it: not compared, and every other open activity matches`, () => {
        const schedule = answered(outOfSequence);
        const comparisons = compared(schedule, recordsOf(schedule, answers));
        const held = new Set(HELD.map(({ id }) => id));
        for (const { id } of HELD) assert.deepEqual(resultOf(comparisons, id, "not-compared").reason, PAST);
        assert.deepEqual(resultOf(comparisons, "M0", "not-compared").reason, { kind: "complete" });
        const others = comparisons.filter(({ id }) => !held.has(id) && id !== "M0");
        assert.equal(others.length, IDS.length + 2);
        assert.deepEqual([...new Set(others.map(({ result }) => result))], ["matches"]);
      });
    }
  }

  const finishing = (type: "FF" | "SF", lag: string, options = {}) =>
    madeUp(`F "f" 4d\n\nX "x" 5d\n    preds F ${type}${lag}\n    progress started 2027-01-06 expected-finish 2027-01-15\n\nN "n" 1d\n    preds X FS\n\nZ "z" 40d\n`, options);

  for (const [type, onTheDate, oneMinuteLater] of [["FF", "+1d", "+1d1m"], ["SF", "+5d", "+5d1m"]] as const) {
    test(`an ${type} that needs the date itself is compared, and one that needs a minute more isn't`, () => {
      const [on, after] = [finishing(type, onTheDate), finishing(type, oneMinuteLater)].map((schedule) => compared(schedule, p6Dates(schedule)));
      assert.deepEqual(resultsOf(on!), { F: "matches", X: "matches", N: "matches", Z: "matches" });
      assert.deepEqual(resultsOf(after!), { F: "matches", X: "not-compared", N: "matches", Z: "matches" });
      assert.deepEqual(resultOf(after!, "X", "not-compared").reason, PAST);
    });
  }

  test("P6's late dates may ignore the FF too: the predecessor still matches", () => {
    const schedule = finishing("FF", "+3d");
    const ignoringIt = p6Dates(edited(schedule, "X", (activity) => ({ ...activity, predecessors: [] })));
    const lateBefore = ignoringIt.get("F")!.stored.lateFinish!;
    const lateX = { lateStart: at("2027-01-18T08:00"), lateFinish: at("2027-01-22T17:00") };
    assert.ok(lateBefore > lateX.lateFinish);
    const comparisons = compared(schedule, withStored(ignoringIt, "X", lateX));
    assert.deepEqual(resultsOf(comparisons), { F: "matches", X: "not-compared", N: "matches", Z: "matches" });
  });

  test("a changed FS into the same activity is still a relationship conflict, in its predecessor's late dates", () => {
    const schedule = madeUp(`A "a" 1d\n\nF "f" 9d\n\nX "x" 5d\n    preds F FF\n    expected-finish 2027-01-15\n\nZ "z" 40d\n    preds X FS\n`);
    const comparisons = compared(withPredecessor(schedule, "X", "A", "FS", 60), p6Dates(schedule));
    assert.deepEqual(conflictsOf(comparisons, "X"), [{ kind: "relationship", predecessor: "A", type: "FS" }]);
  });

  test("a changed duration comes first, and the FF isn't listed beside it", () => {
    const schedule = finishing("FF", "+3d");
    const ignoringIt = p6Dates(edited(schedule, "X", (activity) => ({ ...activity, predecessors: [] })));
    const comparisons = compared(schedule, withRecord(ignoringIt, "X", { durations: { remaining: 480 } }));
    assert.deepEqual(conflictsOf(comparisons, "X"), [{ kind: "duration", scheduleMinutes: 480, p6Minutes: 2400 }]);
  });

  test("a predecessor whose early finish P6 moved with its duration, without F9, is taken at the duration P6 calculated with", () => {
    const schedule = finishing("FF", "+1d");
    const records = p6Dates(schedule);
    for (const [remaining, earlyFinish] of [[7, "2027-01-19T17:00"], [2, "2027-01-12T17:00"]] as const) {
      const comparisons = compared(withDuration(schedule, "F", remaining), withStored(records, "F", { earlyFinish: at(earlyFinish) }));
      onlyStale(comparisons, "F", [{ kind: "duration", scheduleMinutes: remaining * 480, p6Minutes: 1920 }]);
    }
    const past = finishing("FF", "+3d");
    const comparisons = compared(withDuration(past, "F", 1), withStored(p6Dates(past), "F", { earlyFinish: at("2027-01-11T17:00") }));
    assert.deepEqual(resultsOf(comparisons), { F: "stale", X: "not-compared", N: "matches", Z: "matches" });
  });

  test("an FF that Progress Override follows counts, and an FS it ignores doesn't", () => {
    const override = { outOfSequence: "progress-override" };
    const past = finishing("FF", "+3d", override);
    assert.deepEqual(resultOf(compared(past, p6Dates(past)), "X", "not-compared").reason, PAST);
    const ignored = madeUp(`F "f" 9d\n\nX "x" 5d\n    preds F FS\n    progress started 2027-01-06 expected-finish 2027-01-15\n`, override);
    assert.deepEqual(resultsOf(compared(ignored, p6Dates(ignored))), { F: "matches", X: "matches" });
  });

  const carried = (days: number) =>
    madeUp(`A "a" ${days}d\n\nC "c" 1d\n    preds A FS\n    progress complete 2027-01-06 2027-01-06\n\nX "x" 5d\n    preds C FF\n    progress started 2027-01-06 expected-finish 2027-01-15\n\nN "n" 1d\n    preds X FS\n\nZ "z" 40d\n`);

  test("an FF from a completed activity that passes on unfinished logic counts when P6 finishes past the date", () => {
    const [past, before] = [carried(8), carried(3)].map((schedule) => compared(schedule, p6Dates(schedule)));
    assert.deepEqual(resultsOf(past!), { A: "matches", C: "not-compared", X: "not-compared", N: "matches", Z: "matches" });
    assert.deepEqual(resultOf(past!, "X", "not-compared").reason, PAST);
    assert.deepEqual(resultsOf(before!), { A: "matches", C: "not-compared", X: "matches", N: "matches", Z: "matches" });
  });

  test("a milestone moves past its date the same way at every F9, so it's compared", () => {
    const schedule = madeUp(`F "f" 9d\n\nM "m" milestone finish\n    preds F FF\n    expected-finish 2027-01-15\n`);
    assert.deepEqual(resultsOf(compared(schedule, p6Dates(schedule))), { F: "matches", M: "matches" });
  });
});

describe("AC 20, steps 1 and 2 together", () => {
  test("a changed remaining duration on one an FF holds past its date is stale, and P6's dates are kept for the activities around it", () => {
    const schedule = madeUp(FF_PAST);
    const records = p6Dates(schedule);
    const { stored, durations } = records.get("X")!;
    const p6Minutes = durations.remaining!;
    const firstF9 = withRecord(records, "X", { stored: { ...stored, earlyStart: at("2027-01-11T08:00"), earlyFinish: at("2027-01-15T17:00") }, durations: { remaining: p6Minutes + 480 } });
    const comparisons = compared(schedule, withStored(firstF9, "N", { earlyStart: at("2027-01-18T08:00"), earlyFinish: at("2027-01-19T17:00") }));
    onlyStale(comparisons, "X", [{ kind: "duration", scheduleMinutes: p6Minutes + 480, p6Minutes }]);
  });
});

describe("AC 20, step 3: the date was changed without F9", () => {
  for (const [name, text] of Object.entries({ "in progress": STARTED, "not started": NOT_STARTED })) {
    for (const date of ["2027-01-13T17:00", "2027-01-20T17:00", "2027-01-05T17:00", "2027-01-15T16:59"]) {
      test(`${name}, moved from January 15 to ${date}: stale with the new date, and every other activity matches`, () => {
        const schedule = madeUp(text);
        onlyStale(compared(withExpectedFinish(schedule, "X", date), p6Dates(schedule)), "X", [moved(date)]);
      });
    }

    test(`${name}, moved to the Saturday after, it finishes at the same minute and matches`, () => {
      const schedule = madeUp(text);
      assert.equal(resultOf(compared(withExpectedFinish(schedule, "X", "2027-01-16T12:00"), p6Dates(schedule)), "X", "matches").id, "X");
    });
  }

  for (const kind of ["finish-on", "finish-on-or-after"] as const) {
    test(`a ${kind} constraint doesn't move a stale activity's early dates, and isn't a conflict`, () => {
      const constrained = madeUp(NOT_STARTED.replace("    expected-finish", `    constraint ${kind} 2027-01-22\n    expected-finish`));
      const records = p6Dates(constrained);
      assert.equal(records.get("X")?.stored.earlyFinish, "2027-01-15T17:00");
      onlyStale(compared(withExpectedFinish(constrained, "X", "2027-01-13T17:00"), records), "X", [moved("2027-01-13T17:00")]);
    });
  }

  test("a constraint changed too is listed as the file has it", () => {
    const constrained = madeUp(NOT_STARTED.replace("    expected-finish", "    constraint finish-on 2027-02-12\n    expected-finish"));
    const constraint = { kind: "finish-on", at: at("2027-01-20T17:00") } as const;
    const after = withConstraint(withExpectedFinish(constrained, "X", "2027-01-13T17:00"), "X", constraint.kind, constraint.at);
    assert.deepEqual(conflictsOf(compared(after, p6Dates(constrained)), "X"), [moved("2027-01-13T17:00"), { kind: "constraint", constraint }]);
  });

  test("the activities after it are tested against its early start plus P6's duration", () => {
    const schedule = madeUp(STARTED);
    const records = withStored(p6Dates(schedule), "X", { earlyFinish: at("2027-01-20T17:00") });
    onlyStale(compared(withExpectedFinish(schedule, "X", "2027-01-13T17:00"), records), "X", [moved("2027-01-13T17:00")]);
  });

  test("a milestone P6 has before its new date is stale, and every other activity matches", () => {
    const schedule = madeUp(MILESTONE);
    onlyStale(compared(withExpectedFinish(schedule, "X", "2027-01-20T17:00"), p6Dates(schedule)), "X", [moved("2027-01-20T17:00")]);
  });

  test("a stale milestone keeps ignoring a Finish On", () => {
    const schedule = madeUp(MILESTONE.replace("    expected-finish", "    constraint finish-on 2027-02-12\n    expected-finish"));
    onlyStale(compared(withExpectedFinish(schedule, "X", "2027-01-20T17:00"), p6Dates(schedule)), "X", [moved("2027-01-20T17:00")]);
  });

  test("a milestone moved to an earlier date can't be told from logic, so its early dates are unexplained", () => {
    const schedule = madeUp(MILESTONE);
    const comparisons = compared(withExpectedFinish(schedule, "X", "2027-01-13T17:00"), p6Dates(schedule));
    assert.deepEqual(resultsOf(comparisons), { P: "matches", X: "unexplained", N: "thrown-off", Z: "matches" });
  });

  test("a date moved to where an FF already held the activity fits P6's finish, so its early start is unexplained", () => {
    const schedule = madeUp(FF_PAST);
    const comparisons = compared(withExpectedFinish(schedule, "X", p6Dates(schedule).get("X")!.stored.earlyFinish!), p6Dates(schedule));
    assert.deepEqual(resultsOf(comparisons), { P: "matches", X: "unexplained", N: "matches", Z: "matches" });
    assert.deepEqual(resultOf(comparisons, "X", "unexplained").differences.map(({ date, duration }) => date ?? duration), ["earlyStart", "lateStart", "remaining"]);
  });

  test("a milestone's date moved past its P6 date with no work time in between isn't stale: only the clock time differs", () => {
    const schedule = madeUp(MILESTONE);
    const comparisons = compared(withExpectedFinish(schedule, "X", "2027-01-16T12:00"), p6Dates(schedule));
    assert.deepEqual(resultOf(comparisons, "X", "unexplained").differences, [
      { date: "earlyStart", p6: "2027-01-15T17:00", opencpm: "2027-01-18T08:00", workMinutes: 0 },
      { date: "earlyFinish", p6: "2027-01-15T17:00", opencpm: "2027-01-18T08:00", workMinutes: 0 },
    ]);
  });
});

test("a suspended or Resource Dependent activity whose date was changed keeps its own reason", () => {
  const schedule = madeUp(STARTED);
  for (const limitation of ["suspend-resume", "resource-dependent"] as const) {
    const records = withRecord(p6Dates(schedule), "X", { limitations: [limitation] });
    const comparisons = compared(withExpectedFinish(schedule, "X", "2027-01-13T17:00"), records);
    assert.deepEqual(resultsOf(comparisons), { P: "matches", X: "not-compared", N: "matches", Z: "matches" });
    assert.equal(resultOf(comparisons, "X", "not-compared").reason.kind, "import-limitation");
  }
});

describe("AC 20, step 4: otherwise it's compared like any other", () => {
  test("in progress, not started and a milestone match, dates and durations", () => {
    for (const text of [STARTED, NOT_STARTED, MILESTONE, STARTED.replace("2027-01-15", "2027-01-08"), NOT_STARTED.replace("2027-01-15", "2027-01-11")]) {
      const schedule = madeUp(text);
      assert.deepEqual(resultsOf(compared(schedule, p6Dates(schedule))), { P: "matches", X: "matches", N: "matches", Z: "matches" });
    }
  });

  test("a wrong At Completion is a difference", () => {
    const schedule = madeUp(STARTED);
    const comparisons = compared(schedule, withRecord(p6Dates(schedule), "X", { durations: { remaining: 2400, atCompletion: 480 } }));
    assert.deepEqual(resultOf(comparisons, "X", "unexplained").differences.map(({ duration }) => duration), ["atCompletion"]);
  });
});
