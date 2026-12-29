import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { ACTIVITY_KINDS, CONSTRAINT_KINDS, diagnosticCodes, localDateTimeSchema, type LimitationCode, type Schedule } from "@opencpm/lang";
import { compareWithP6, type NotComparedReason } from "../src/compare/compareWithP6.ts";
import type { CodeTreatments, ImportTreatments } from "../src/compare/treatment.ts";
import { LIMITATION_ISSUES, type RecordedLimitation, type StoredDates } from "../src/read.ts";
import { readFixture } from "./fixtures.ts";
import { edited, frozen, madeUp, p6Dates, resultOf, resultsOf, withRecord, type P6Records } from "./p6Dates.ts";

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

  test("an activity with no P6 dates, linked to a level of effort directly or through complete work, leaves the others matching", () => {
    const crane = (links: string) => `L "crane" level-of-effort\n    preds ${links}\n`;
    const ahead = `D "d" 1d\n    progress complete 2027-01-04 2027-01-04\n\n`;
    for (const [activities, results] of [
      [`${CHAIN}\nNEW "new" 2d\n    preds A FS\n\n${crane("NEW SS, NEW FF")}`, {}],
      [`${ahead}${CHAIN}\nNEW "new" 2d\n    preds D FS\n\n${crane("D SS, C FF")}`, { D: "not-compared" }],
      [`${CHAIN}\nNEW "new" 2d\n    progress started 2027-01-04 remaining 1d\n\n${crane("NEW SS, C FF")}`, {}],
    ] as const) {
      for (const outOfSequence of ["progress-override", "retained-logic"]) {
        const schedule = madeUp(activities, { outOfSequence });
        assert.deepEqual(resultsOf(compared(schedule, withRecord(p6Dates(schedule), "NEW", { stored: {} }))), { A: "matches", B: "matches", C: "matches", L: "not-compared", NEW: "not-compared", ...results });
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
    C0910: { schedule: () => madeUp(`${CHAIN}\nL "l" level-of-effort\n    preds A SS, C FF\n`), others: "matches" },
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

  test("C0912, on a level of effort over As Late As Possible work, changes no reason and no other activity's result", () => {
    const schedule = madeUp(`${CHAIN}\nLATE "late" 1d\n    preds A FS\n    constraint as-late-as-possible\n\nL "l" level-of-effort\n    preds LATE SS, C FF\n`);
    const comparisons = compared(schedule);
    assert.deepEqual(resultOf(comparisons, "L", "not-compared").reason, { kind: "not-calculated", code: "C0910" });
    assert.deepEqual(resultsOf(comparisons), { A: "matches", B: "matches", C: "matches", L: "not-compared", LATE: "not-compared" });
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
