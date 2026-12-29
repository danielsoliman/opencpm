import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { calculate } from "./helpers/calculate.ts";
import { FIVE_DAY, PROJECT, calculatedOf, scheduleOf, withBasics } from "./helpers/project.ts";

const OUT_OF_SEQUENCE = ["progress-override", "retained-logic"] as const;

type Options = { dataDate?: string; outOfSequence?: (typeof OUT_OF_SEQUENCE)[number]; calendar?: string };

function calculatedWith(activities: string, { dataDate = "2027-03-08", outOfSequence = "progress-override", calendar = FIVE_DAY }: Options = {}) {
  const project = PROJECT.replace("data-date 2027-03-01", `data-date ${dataDate}`).replace("out-of-sequence progress-override", `out-of-sequence ${outOfSequence}`);
  return calculatedOf(withBasics({ "project.cpm": project, "calendars/5day.cpm": calendar, "activities.cpm": activities }));
}

function scheduledOf(activities: string, options?: Options) {
  const { activities: results } = calculatedWith(activities, options);
  return (id: string) => {
    const result = results.find((one) => one.id === id);
    assert.ok(result?.result === "scheduled", `${id} isn't scheduled`);
    return result;
  };
}

function resultsOf(activities: string, options?: Options) {
  const resultOf = scheduledOf(activities, options);
  return (id: string) => {
    const result = resultOf(id);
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
});

const HOLDER = `P "Holds it" 10d\n    constraint start-on 2027-03-08\n\n`;

const toCome = (expectedFinish: string, more = "") => `A "To come" 10d\n${more}    expected-finish ${expectedFinish}\n`;
const milestone = (edge: "start" | "finish", expectedFinish: string, more = "") => `A "Milestone" milestone ${edge}\n${more}    expected-finish ${expectedFinish}\n`;

describe("an activity that hasn't started", () => {
  test("runs from its early start to the date, whatever duration is typed", () => {
    for (const duration of ["2d", "5d", "20d"]) {
      const { durations, ...result } = scheduledOf(`A "To come" ${duration}\n    expected-finish 2027-03-12\n`)("A");
      assert.deepEqual([result.earlyStart, result.earlyFinish], ["2027-03-08T08:00", "2027-03-12T16:00"], duration);
      assert.deepEqual(durations, { plannedHours: 40, remainingHours: 40, actualHours: 0, atCompletionHours: 40, durationPercentComplete: 0 }, duration);
    }
  });

  for (const outOfSequence of OUT_OF_SEQUENCE) {
    test(`an FS from Fri Mar 19 starts it Mon Mar 22, and it still finishes on its date, under ${outOfSequence}`, () => {
      assert.deepEqual(early(resultsOf(HOLDER + toCome("2027-03-26", "    preds P FS\n"), { outOfSequence })("A")), [5, "2027-03-22T08:00", "2027-03-26T16:00"]);
    });

    test(`an FS that starts it after the date leaves 0d at that start, under ${outOfSequence}`, () => {
      assert.deepEqual(early(resultsOf(HOLDER + toCome("2027-03-12", "    preds P FS\n"), { outOfSequence })("A")), [0, "2027-03-22T08:00", "2027-03-22T08:00"]);
    });
  }

  test("a Start On or Start On or After starts it, and it finishes on the date", () => {
    for (const kind of ["start-on", "start-on-or-after"]) {
      assert.deepEqual(early(resultsOf(toCome("2027-03-12", `    constraint ${kind} 2027-03-10\n`))("A")), [3, "2027-03-10T08:00", "2027-03-12T16:00"], kind);
    }
  });

  test("a Finish On or Finish On or After doesn't move its early dates, and only Finish On limits its late finish", () => {
    const beside = `\nB "Longest" 20d\n`;
    for (const [kind, lateFinish] of [["finish-on", "2027-03-17T16:00"], ["finish-on-or-after", "2027-04-02T16:00"]] as const) {
      const result = resultsOf(toCome("2027-03-12", `    constraint ${kind} 2027-03-17\n`) + beside)("A");
      assert.deepEqual([...early(result), result.lateFinish], [5, "2027-03-08T08:00", "2027-03-12T16:00", lateFinish], kind);
    }
  });
});

describe("a milestone", () => {
  const at = (activities: string, options?: Options) => resultsOf(activities, options)("A").earlyFinish;

  test("moves to a later date, a start milestone to the start of that day's work and a finish milestone to its end", () => {
    assert.equal(at(milestone("start", "2027-03-31")), "2027-03-31T08:00");
    assert.equal(at(milestone("finish", "2027-03-31")), "2027-03-31T16:00");
    assert.equal(at(milestone("finish", "2027-03-31 10:00")), "2027-03-31T10:00");
  });

  test("ignores a date earlier than its logic, even one before the data date", () => {
    for (const date of ["2027-03-12", "2027-03-03"]) {
      assert.equal(at(HOLDER + milestone("start", date, "    preds P FS\n")), "2027-03-22T08:00", date);
      assert.equal(at(HOLDER + milestone("finish", date, "    preds P FS\n")), "2027-03-19T16:00", date);
    }
  });

  test("moves to a later Start On or Start On or After, but not to a later Finish On or Finish On or After", () => {
    for (const kind of ["start-on", "start-on-or-after"]) assert.equal(at(milestone("start", "2027-03-12", `    constraint ${kind} 2027-03-17\n`)), "2027-03-17T08:00", kind);
    for (const kind of ["finish-on", "finish-on-or-after"]) {
      assert.equal(at(milestone("finish", "2027-03-12", `    constraint ${kind} 2027-03-17\n`)), "2027-03-12T16:00", kind);
      assert.equal(at(HOLDER + milestone("finish", "2027-03-12", `    preds P FS\n    constraint ${kind} 2027-03-24\n`)), "2027-03-19T16:00", `${kind}, with the date before its logic`);
    }
  });

  test("a Finish On still limits its late date", () => {
    const { lateFinish } = resultsOf(`${milestone("finish", "2027-03-12", "    constraint finish-on 2027-03-17\n")}\nB "Longest" 20d\n`)("A");
    assert.equal(lateFinish, "2027-03-17T16:00");
  });

  test("has no durations", () => {
    assert.deepEqual(scheduledOf(milestone("finish", "2027-03-12"))("A").durations, { plannedHours: 0, remainingHours: 0, actualHours: 0, atCompletionHours: 0, durationPercentComplete: 0 });
  });
});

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

      test(`criterion 7: the same when it hasn't started and the first line says ${duration}, under ${outOfSequence}`, () => {
        const activities = `${HOLDER}A "To come" ${duration}\n    preds P FF\n    expected-finish 2027-03-12\n`;
        assert.deepEqual(early(resultsOf(activities, { outOfSequence })("A")), [5, "2027-03-15T08:00", "2027-03-19T16:00"]);
        assert.deepEqual(warningsOf(activities, { outOfSequence }), ["warning C0706 A can't finish by its expected finish, 2027-03-12 16:00: logic or a start constraint holds it to 2027-03-19 16:00"]);
      });
    }

    test(`an SF gives the same as an FF, under ${outOfSequence}`, () => {
      const activities = `P "Starts Mar 22" 1d\n    constraint start-on 2027-03-22\n\n${started("2027-03-12", "    preds P SF\n")}`;
      assert.deepEqual(early(resultsOf(activities, { outOfSequence })("A")), [5, "2027-03-15T08:00", "2027-03-22T08:00"]);
    });
  }
});

describe("when an FS predecessor slips from Tue Mar 9 to Tue Mar 16, with an expected finish of Fri Mar 19", () => {
  const slipping = (days: number, activity: string) => `P "Slips" ${days}d\n    constraint start-on 2027-03-08\n\n${activity}`;
  const daysLeft = (activity: string, outOfSequence: (typeof OUT_OF_SEQUENCE)[number]) =>
    [2, 7].map((days) => {
      const { remainingDays, earlyFinish } = resultsOf(slipping(days, activity), { outOfSequence })("A");
      assert.equal(earlyFinish, "2027-03-19T16:00");
      return remainingDays;
    });
  const FS = "    preds P FS\n";

  test("one that hasn't started gets shorter under either setting", () => {
    for (const outOfSequence of OUT_OF_SEQUENCE) assert.deepEqual(daysLeft(toCome("2027-03-19", FS), outOfSequence), [8, 3]);
  });

  test("one in progress gets shorter under Retained Logic, and keeps its days under Progress Override", () => {
    assert.deepEqual(daysLeft(started("2027-03-19", FS), "retained-logic"), [8, 3]);
    assert.deepEqual(daysLeft(started("2027-03-19", FS), "progress-override"), [10, 10]);
  });
});

describe("criterion 12: the warnings", () => {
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

  test("C0706 when it starts before its date, and an FF makes it finish a day later than the date", () => {
    const finishesMonday = `P "Holds it" 5d\n    constraint start-on 2027-03-09\n\n`;
    const activities = finishesMonday + toCome("2027-03-12", "    preds P FF\n");
    assert.deepEqual(early(resultsOf(activities)("A")), [5, "2027-03-09T08:00", "2027-03-15T16:00"]);
    assert.deepEqual(warningsOf(activities), isHeld("2027-03-12 16:00", "2027-03-15 16:00"));
  });

  test("an activity or milestone that gets C0705 doesn't also get C0706", () => {
    assert.deepEqual(warningsOf(HOLDER + started("2027-03-05", "    preds P FF\n")), isPassed("2027-03-05 16:00"));
    assert.deepEqual(warningsOf(HOLDER + toCome("2027-03-05", "    preds P FF\n")), isPassed("2027-03-05 16:00"));
    assert.deepEqual(warningsOf(HOLDER + milestone("finish", "2027-03-05", "    preds P FS\n")), isPassed("2027-03-05 16:00"));
  });

  test("C0705 for an activity that hasn't started and for each milestone, before the data date and on it, but not a minute after it", () => {
    for (const written of [toCome, (date: string) => milestone("start", date), (date: string) => milestone("finish", date)]) {
      assert.deepEqual(warningsOf(written("2027-03-09 12:00"), { dataDate: "2027-03-10 12:00" }), isPassed("2027-03-09 12:00"));
      assert.deepEqual(warningsOf(written("2027-03-10 12:00"), { dataDate: "2027-03-10 12:00" }), isPassed("2027-03-10 12:00"));
      assert.deepEqual(warningsOf(written("2027-03-10 12:01"), { dataDate: "2027-03-10 12:00" }), []);
    }
  });

  test("C0706 when an FS or a start constraint starts an activity after its date", () => {
    assert.deepEqual(warningsOf(HOLDER + toCome("2027-03-12", "    preds P FS\n")), isHeld("2027-03-12 16:00", "2027-03-22 08:00"));
    assert.deepEqual(warningsOf(toCome("2027-03-12", "    constraint start-on 2027-03-17\n")), isHeld("2027-03-12 16:00", "2027-03-17 08:00"));
    assert.deepEqual(warningsOf(HOLDER + toCome("2027-03-26", "    preds P FS\n")), []);
  });

  test("C0706 when logic or a start constraint puts a milestone later than its date, with work time in between", () => {
    assert.deepEqual(warningsOf(HOLDER + milestone("finish", "2027-03-12", "    preds P FS\n")), isHeld("2027-03-12 16:00", "2027-03-19 16:00"));
    assert.deepEqual(warningsOf(milestone("start", "2027-03-12", "    constraint start-on 2027-03-17\n")), isHeld("2027-03-12 08:00", "2027-03-17 08:00"));
    assert.deepEqual(warningsOf(HOLDER + milestone("start", "2027-03-19 16:00", "    preds P FS\n")), []);
    assert.deepEqual(warningsOf(HOLDER + milestone("start", "2027-03-19 15:59", "    preds P FS\n")), isHeld("2027-03-19 15:59", "2027-03-22 08:00"));
    assert.deepEqual(warningsOf(milestone("finish", "2027-03-31")), []);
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

  test("each names the activity's place in the data when the schedule didn't come from text", () => {
    const { activities, ...rest } = scheduleOf(withBasics({ "project.cpm": PROJECT.replace("2027-03-01", "2027-03-08"), "activities.cpm": `${HOLDER}${toCome("2027-03-12", "    preds P FF\n")}\nB "Late" 5d\n    expected-finish 2027-03-05\n` }));
    const { diagnostics } = calculate({ ...rest, activities: activities.map(({ source, ...activity }) => activity) });
    assert.deepEqual(
      diagnostics.filter(({ code }) => code === "C0705" || code === "C0706").map(({ code, where }) => [code, where]),
      [
        ["C0705", { path: "activities[2]" }],
        ["C0706", { path: "activities[1]" }],
      ],
    );
  });

  describe("C0707, an activity that hasn't started", () => {
    const notStarted = (activities: string, options?: Options) =>
      calculatedWith(activities, options)
        .diagnostics.filter(({ code }) => code === "C0707")
        .map(({ severity, message }) => `${severity} ${message}`);
    const setsItsDuration = (date: string) => [`warning A hasn't started, so its expected finish, ${date}, sets its duration: if an FS or SS predecessor delays its start, it gets shorter instead of finishing later`];

    test("is given whether or not it finishes on its date, beside C0705 and C0706", () => {
      assert.deepEqual(notStarted(toCome("2027-03-19")), setsItsDuration("2027-03-19 16:00"));
      assert.deepEqual(notStarted(toCome("2027-03-05")), setsItsDuration("2027-03-05 16:00"));
      assert.deepEqual(notStarted(HOLDER + toCome("2027-03-12", "    preds P FS\n")), setsItsDuration("2027-03-12 16:00"));
    });

    test("isn't given to one in progress, a milestone, or one with no expected finish", () => {
      assert.deepEqual(notStarted(started("2027-03-19")), []);
      assert.deepEqual(notStarted(milestone("start", "2027-03-19")), []);
      assert.deepEqual(notStarted(milestone("finish", "2027-03-19")), []);
      assert.deepEqual(notStarted(`A "No date" 10d\n`), []);
    });
  });

  test("C0705 is given even when out-of-sequence actual-dates stops the calculation", () => {
    const project = PROJECT.replace("progress-override", "actual-dates");
    const { calculated, diagnostics } = calculatedOf(withBasics({ "project.cpm": project, "activities.cpm": started("2027-02-26") }));
    assert.equal(calculated, false);
    assert.ok(diagnostics.some(({ code }) => code === "C0705"));
  });
});
