import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { FIVE_DAY, PROJECT, calculatedOf, withBasics } from "./helpers/project.ts";

const OUT_OF_SEQUENCE = ["progress-override", "retained-logic"] as const;

type Options = { dataDate?: string; outOfSequence?: (typeof OUT_OF_SEQUENCE)[number]; calendar?: string };

function calculatedWith(activities: string, { dataDate = "2027-03-08", outOfSequence = "progress-override", calendar = FIVE_DAY }: Options = {}) {
  const project = PROJECT.replace("data-date 2027-03-01", `data-date ${dataDate}`).replace("out-of-sequence progress-override", `out-of-sequence ${outOfSequence}`);
  return calculatedOf(withBasics({ "project.cpm": project, "calendars/5day.cpm": calendar, "activities.cpm": activities }));
}

function resultsOf(activities: string, options?: Options) {
  const { activities: results } = calculatedWith(activities, options);
  return (id: string) => {
    const result = results.find((one) => one.id === id);
    assert.ok(result?.result === "scheduled", `${id} isn't scheduled`);
    const { earlyStart, earlyFinish, lateStart, lateFinish, totalFloatHours, durations } = result;
    return { earlyStart, earlyFinish, lateStart, lateFinish, totalFloatHours, remainingDays: durations.remainingHours / 8 };
  };
}

const warningsOf = (activities: string, options?: Options) =>
  calculatedWith(activities, options)
    .diagnostics.filter(({ code }) => code === "C0705" || code === "C0706")
    .map(({ code, severity, message }) => `${severity} ${code} ${message}`);

const early = ({ remainingDays, earlyStart, earlyFinish }: ReturnType<ReturnType<typeof resultsOf>>) => [remainingDays, earlyStart, earlyFinish];

const started = (expectedFinish: string, more = "") => `A "Started" 10d\n${more}    progress started 2027-03-01 expected-finish ${expectedFinish}\n`;

describe("criterion 5: the demo", () => {
  const DEMO = `A2010 "Clear and Grade Building Pad" 10d
    progress complete 2027-02-08 2027-02-19

A2100 "Install Underground Utilities" 15d
    preds A2010 SS+5d
    progress started 2027-02-22 expected-finish 2027-03-12

A2200 "Install Storm Drain" 10d
    preds A2100 FS
`;

  test("a data date of Mon Mar 8 leaves 5d, finishing Fri Mar 12, and its FS successor starts Mon Mar 15", () => {
    const resultOf = resultsOf(DEMO, { dataDate: "2027-03-08" });
    assert.deepEqual(early(resultOf("A2100")), [5, "2027-03-08T08:00", "2027-03-12T16:00"]);
    assert.equal(resultOf("A2200").earlyStart, "2027-03-15T08:00");
  });

  test("a data date of Wed Mar 10 leaves 3d, with the same finish", () => {
    assert.deepEqual(early(resultsOf(DEMO, { dataDate: "2027-03-10" })("A2100")), [3, "2027-03-10T08:00", "2027-03-12T16:00"]);
  });

  test("a data date of Mon Mar 15 leaves 0d", () => {
    assert.deepEqual(early(resultsOf(DEMO, { dataDate: "2027-03-15" })("A2100")), [0, "2027-03-15T08:00", "2027-03-15T08:00"]);
  });
});

describe("the date sets the remaining duration", () => {
  test("a Saturday finishes at the end of Friday's work", () => {
    assert.deepEqual(early(resultsOf(started("2027-03-13 12:00"))("A")), [5, "2027-03-08T08:00", "2027-03-12T16:00"]);
  });

  test("a holiday finishes at the end of the workday before", () => {
    assert.deepEqual(early(resultsOf(started("2027-03-12 12:00"), { calendar: `${FIVE_DAY}    holiday 2027-03-12\n` })("A")), [4, "2027-03-08T08:00", "2027-03-11T16:00"]);
  });

  test("09:00 on a workday finishes at 09:00", () => {
    assert.deepEqual(early(resultsOf(started("2027-03-12 09:00"))("A")), [4.125, "2027-03-08T08:00", "2027-03-12T09:00"]);
  });

  test("one minute of work after the start is still a remaining duration, and the start itself isn't", () => {
    assert.deepEqual(early(resultsOf(started("2027-03-08 08:01"))("A")), [1 / 480, "2027-03-08T08:00", "2027-03-08T08:01"]);
    assert.deepEqual(early(resultsOf(started("2027-03-08 08:00"))("A")), [0, "2027-03-08T08:00", "2027-03-08T08:00"]);
  });

  test("late dates and float use it as they'd use a typed one", () => {
    const beside = `\nB "Longest" 10d\n`;
    const typed = `A "Started" 10d\n    progress started 2027-03-01 remaining 5d\n`;
    assert.deepEqual(resultsOf(started("2027-03-12") + beside)("A"), resultsOf(typed + beside)("A"));
    assert.equal(resultsOf(started("2027-03-12") + beside)("A").totalFloatHours, 40);
  });

  test("a finish-on constraint leaves the early dates alone and limits the late finish", () => {
    const beside = `\nB "Longest" 20d\n`;
    const { earlyFinish, lateFinish } = resultsOf(started("2027-03-12", "    constraint finish-on 2027-03-17\n") + beside)("A");
    assert.deepEqual([earlyFinish, lateFinish], ["2027-03-12T16:00", "2027-03-17T16:00"]);
  });

  test("an as-late-as-possible activity shows late dates only, with the remaining duration from the date", () => {
    const calculated = calculatedWith(`${started("2027-03-12", "    constraint as-late-as-possible\n")}\nB "Longest" 10d\n`);
    const result = calculated.activities.find(({ id }) => id === "A");
    assert.ok(result?.result === "late-only");
    assert.deepEqual([result.lateStart, result.lateFinish, result.durations.remainingHours], ["2027-03-15T08:00", "2027-03-19T16:00", 40]);
  });
});

const HOLDER = `P "Holds it" 10d\n    constraint start-on 2027-03-08\n\n`;

describe("logic holds it past the date", () => {

  test("under Retained Logic, an FS that starts it after the date leaves 0d at that start; Progress Override ignores the FS", () => {
    const activities = HOLDER + started("2027-03-12", "    preds P FS\n");
    assert.deepEqual(early(resultsOf(activities, { outOfSequence: "retained-logic" })("A")), [0, "2027-03-22T08:00", "2027-03-22T08:00"]);
    assert.deepEqual(early(resultsOf(activities, { outOfSequence: "progress-override" })("A")), [5, "2027-03-08T08:00", "2027-03-12T16:00"]);
  });

  for (const outOfSequence of OUT_OF_SEQUENCE) {
    for (const duration of ["3d", "5d", "10d"]) {
      test(`criterion 7: an FF from Fri Mar 19 gives 5d and Mar 19 when the first line says ${duration}, under ${outOfSequence}`, () => {
        const activities = `${HOLDER}A "Started" ${duration}\n    preds P FF\n    progress started 2027-03-01 expected-finish 2027-03-12\n`;
        assert.deepEqual(early(resultsOf(activities, { outOfSequence })("A")), [5, "2027-03-15T08:00", "2027-03-19T16:00"]);
      });
    }

    test(`an SF gives the same as an FF, under ${outOfSequence}`, () => {
      const activities = `P "Starts Mar 22" 1d\n    constraint start-on 2027-03-22\n\n${started("2027-03-12", "    preds P SF\n")}`;
      assert.deepEqual(early(resultsOf(activities, { outOfSequence })("A")), [5, "2027-03-15T08:00", "2027-03-22T08:00"]);
    });
  }
});

describe("criterion 12: the warnings, in progress", () => {
  const isPassed = (date: string) => [`warning C0705 A isn't complete, and its expected finish, ${date}, isn't after the data date`];
  const isHeld = (date: string, finish: string) => [`warning C0706 A can't finish by its expected finish, ${date}: logic or a start constraint holds it to ${finish}`];

  test("C0705 for a date before the data date, and for one equal to it, but not for one a minute after it", () => {
    assert.deepEqual(warningsOf(started("2027-03-05"), { dataDate: "2027-03-08" }), isPassed("2027-03-05 16:00"));
    assert.deepEqual(warningsOf(started("2027-03-10 12:00"), { dataDate: "2027-03-10 12:00" }), isPassed("2027-03-10 12:00"));
    assert.deepEqual(warningsOf(started("2027-03-10 12:01"), { dataDate: "2027-03-10 12:00" }), []);
  });

  test("a date with its remaining duration to spare gives neither", () => {
    assert.deepEqual(warningsOf(started("2027-03-12")), []);
    assert.deepEqual(warningsOf(started("2027-03-13 12:00")), []);
  });

  test("a completed activity gives neither", () => {
    assert.deepEqual(warningsOf(`A "Done" 5d\n    progress complete 2027-02-22 2027-02-26\n`), []);
  });

  test("C0706 when the early start is after the date, and when it's right on it", () => {
    const held = HOLDER + started("2027-03-12", "    preds P FS\n");
    assert.deepEqual(warningsOf(held, { outOfSequence: "retained-logic" }), isHeld("2027-03-12 16:00", "2027-03-22 08:00"));
    const onTheStart = HOLDER + started("2027-03-22 08:00", "    preds P FS\n");
    assert.deepEqual(warningsOf(onTheStart, { outOfSequence: "retained-logic" }), isHeld("2027-03-22 08:00", "2027-03-22 08:00"));
  });

  for (const outOfSequence of OUT_OF_SEQUENCE) {
    test(`criterion 7: C0706 when an FF or SF makes it finish later than the date, and not when it finishes on it, under ${outOfSequence}`, () => {
      assert.deepEqual(warningsOf(HOLDER + started("2027-03-12", "    preds P FF\n"), { outOfSequence }), isHeld("2027-03-12 16:00", "2027-03-19 16:00"));
      assert.deepEqual(warningsOf(HOLDER + started("2027-03-12", "    preds P SF+10d\n"), { outOfSequence }), isHeld("2027-03-12 16:00", "2027-03-19 16:00"));
      assert.deepEqual(warningsOf(HOLDER + started("2027-03-19", "    preds P FF\n"), { outOfSequence }), []);
    });
  }

  test("an activity that gets C0705 doesn't also get C0706", () => {
    assert.deepEqual(warningsOf(HOLDER + started("2027-03-05", "    preds P FF\n")), isPassed("2027-03-05 16:00"));
  });

  test("each is where its activity is, sorted in with the other diagnostics", () => {
    const { diagnostics } = calculatedWith(`${HOLDER}${started("2027-03-12", "    preds P FF\n")}\nB "Late" 5d\n    progress started 2027-03-01 expected-finish 2027-03-05\n`);
    assert.deepEqual(
      diagnostics.map(({ code, where }) => [code, "line" in where && where.line]),
      [
        ["C0605", 1],
        ["C0605", 8],
        ["C0606", 4],
        ["C0606", 8],
        ["C0705", 8],
        ["C0706", 4],
      ],
    );
  });

  test("C0705 is given even when out-of-sequence actual-dates stops the calculation", () => {
    const project = PROJECT.replace("progress-override", "actual-dates");
    const { calculated, diagnostics } = calculatedOf(withBasics({ "project.cpm": project, "activities.cpm": started("2027-02-26") }));
    assert.equal(calculated, false);
    assert.ok(diagnostics.some(({ code }) => code === "C0705"));
  });
});
