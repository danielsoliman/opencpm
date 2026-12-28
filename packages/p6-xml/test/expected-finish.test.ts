import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { importP6Xml } from "../src/read.ts";
import { activity, element, p6, read, wbs, type Fields } from "./p6File.ts";

const DATE = "2027-03-12T16:00:00";
const FEBRUARY_30 = "2027-02-30T16:00:00";
const STARTED = { Status: "In Progress", ActualStartDate: "2027-02-22T08:00:00" };
const COMPLETE = { Status: "Completed", ActualStartDate: "2027-02-22T08:00:00", ActualFinishDate: "2027-02-26T16:00:00" };
const LEVEL_OF_EFFORT = { Type: "Level of Effort" };

const SITE = wbs("100", "SITE", "Sitework");
const fileWith = (activities: Readonly<Record<string, Fields>>, project: Fields = {}, block = "") =>
  p6({ project, inside: block + SITE + Object.entries(activities).map(([id, fields]) => activity(id, fields)).join("") });

function onA1(fields: Fields, project: Fields = {}) {
  const { schedule, activities, expectedFinishesLeftOut } = read(fileWith({ A1: { ExpectedFinishDate: DATE, ...fields } }, project));
  return { progress: schedule.activities[0]?.progress, limitations: activities.get("A1")?.limitations, expectedFinishesLeftOut };
}

const WITH_THE_DATE = { status: "in-progress", actualStart: "2027-02-22T08:00", expectedFinish: "2027-03-12T16:00" };
const WITH_THE_REMAINING = { status: "in-progress", actualStart: "2027-02-22T08:00", remaining: 480 };
const leftOut = (reason: string) => [{ id: "A1", date: "2027-03-12T16:00", reason }];

describe("an Expected Finish on an activity in progress", () => {
  for (const [what, setting] of [["on", "1"], ["not in the file", undefined]] as const) {
    test(`comes in, in place of the remaining duration, when P6's option is ${what}`, () => {
      assert.deepEqual(onA1(STARTED, { UseExpectedFinishDates: setting }), { progress: WITH_THE_DATE, limitations: [], expectedFinishesLeftOut: [] });
    });
  }

  for (const setting of ["0", "yes"]) {
    test(`is left out, and the remaining duration comes in, when P6's option is "${setting}"`, () => {
      assert.deepEqual(onA1(STARTED, { UseExpectedFinishDates: setting }), { progress: WITH_THE_REMAINING, limitations: [], expectedFinishesLeftOut: leftOut("option-off") });
    });
  }

  test("the ScheduleOptions block's setting wins over the project's", () => {
    const block = element("ScheduleOptions", { UseExpectedFinishDates: "0" });
    const { expectedFinishesLeftOut } = read(fileWith({ A1: { ...STARTED, ExpectedFinishDate: DATE } }, { UseExpectedFinishDates: "1" }, block));
    assert.deepEqual(expectedFinishesLeftOut, leftOut("option-off"));
  });

  test("comes in when it's at the data date or before it", () => {
    for (const [written, expectedFinish] of [["2027-03-01T00:00:00", "2027-03-01T00:00"], ["2027-02-26T16:00:00", "2027-02-26T16:00"]]) {
      assert.deepEqual(onA1({ ...STARTED, ExpectedFinishDate: written }).progress, { ...WITH_THE_DATE, expectedFinish });
    }
  });

  test("comes in on a Resource Dependent and a suspended activity", () => {
    assert.deepEqual(onA1({ ...STARTED, Type: "Resource Dependent" }), { progress: WITH_THE_DATE, limitations: ["resource-dependent"], expectedFinishesLeftOut: [] });
    assert.deepEqual(onA1({ ...STARTED, SuspendDate: "2027-02-24T08:00:00" }), { progress: WITH_THE_DATE, limitations: ["suspend-resume"], expectedFinishesLeftOut: [] });
  });

  test("the remaining duration may be missing with one, and may not without one or with the option off", () => {
    const noRemaining = { ...STARTED, RemainingDuration: undefined };
    assert.deepEqual(onA1(noRemaining).progress, WITH_THE_DATE);
    for (const xml of [fileWith({ A1: noRemaining }), fileWith({ A1: { ...noRemaining, ExpectedFinishDate: DATE } }, { UseExpectedFinishDates: "0" })]) {
      assert.deepEqual(importP6Xml(xml).diagnostics.map(({ code, message }) => `${code} ${message}`), ["C0801 Activity A1: it has no Remaining Duration"]);
    }
  });
});

describe("an Expected Finish on an activity or milestone that hasn't started", () => {
  const TO_COME = { status: "not-started", expectedFinish: "2027-03-12T16:00" };
  const TYPES = ["Task Dependent", "Resource Dependent", "Start Milestone", "Finish Milestone"];

  test("comes in, whatever remaining duration the file has, or none", () => {
    for (const Type of TYPES) {
      const limitations = Type === "Resource Dependent" ? ["resource-dependent"] : [];
      for (const RemainingDuration of ["8.0", undefined]) assert.deepEqual(onA1({ Type, RemainingDuration }), { progress: TO_COME, limitations, expectedFinishesLeftOut: [] }, Type);
    }
  });

  test("is left out, and the planned duration stands, when P6's option is off", () => {
    for (const Type of TYPES) {
      const { progress, expectedFinishesLeftOut } = onA1({ Type }, { UseExpectedFinishDates: "0" });
      assert.deepEqual([progress, expectedFinishesLeftOut], [{ status: "not-started" }, leftOut("option-off")], Type);
    }
  });

  test("the planned duration still has to be there, because the date doesn't replace it", () => {
    const { diagnostics } = importP6Xml(fileWith({ A1: { ExpectedFinishDate: DATE, PlannedDuration: undefined } }));
    assert.deepEqual(diagnostics.map(({ code, message }) => `${code} ${message}`), ["C0801 Activity A1: it has no Planned Duration"]);
  });
});

describe("an Expected Finish that's left out", () => {
  test("on a complete activity or milestone, and on a level of effort, complete or not", () => {
    assert.deepEqual(onA1(COMPLETE).expectedFinishesLeftOut, leftOut("complete"));
    assert.deepEqual(onA1({ ...COMPLETE, Type: "Finish Milestone" }).expectedFinishesLeftOut, leftOut("complete"));
    assert.deepEqual(onA1({ ...STARTED, ...LEVEL_OF_EFFORT }).expectedFinishesLeftOut, leftOut("level-of-effort"));
    assert.deepEqual(onA1({ ...COMPLETE, ...LEVEL_OF_EFFORT }).expectedFinishesLeftOut, leftOut("level-of-effort"));
  });

  test("on an As Late As Possible activity or milestone, whose remaining duration comes in, because P6 ignores the date there", () => {
    const late = { PrimaryConstraintType: "As Late As Possible" };
    assert.deepEqual(onA1({ ...STARTED, ...late }), { progress: WITH_THE_REMAINING, limitations: [], expectedFinishesLeftOut: leftOut("as-late-as-possible") });
    for (const Type of ["Task Dependent", "Start Milestone", "Finish Milestone"]) {
      assert.deepEqual(onA1({ ...late, Type }), { progress: { status: "not-started" }, limitations: [], expectedFinishesLeftOut: leftOut("as-late-as-possible") });
    }
    assert.deepEqual(onA1({ ...COMPLETE, ...late }).expectedFinishesLeftOut, leftOut("complete"));
    const noRemaining = fileWith({ A1: { ...STARTED, ...late, ExpectedFinishDate: DATE, RemainingDuration: undefined } });
    assert.deepEqual(importP6Xml(noRemaining).diagnostics.map(({ message }) => message), ["Activity A1: it has no Remaining Duration"]);
  });

  test("the list is sorted by Activity ID, and with the option off every date has that reason", () => {
    const dated = { ExpectedFinishDate: DATE };
    const activities = { B1: { ...COMPLETE, ...dated }, A3: { ...LEVEL_OF_EFFORT, ...dated }, C1: {}, A2: { ...STARTED, ...dated }, A1: dated };
    const listed = (project: Fields) => read(fileWith(activities, project)).expectedFinishesLeftOut.map(({ id, reason }) => [id, reason]);
    assert.deepEqual(listed({}), [["A3", "level-of-effort"], ["B1", "complete"]]);
    assert.deepEqual(listed({ UseExpectedFinishDates: "0" }), [["A1", "option-off"], ["A2", "option-off"], ["A3", "option-off"], ["B1", "option-off"]]);
  });

  test("one that isn't a date stops the import, on any activity and with the option on or off", () => {
    for (const fields of [STARTED, COMPLETE, LEVEL_OF_EFFORT, {}]) {
      for (const UseExpectedFinishDates of ["1", "0"]) {
        const problems = (ExpectedFinishDate: string) =>
          importP6Xml(fileWith({ A1: { ...fields, ExpectedFinishDate } }, { UseExpectedFinishDates })).diagnostics.map(({ code, message }) => `${code} ${message}`);
        assert.deepEqual(problems("banana"), [`C0802 Activity A1: Expected Finish "banana" isn't a date as P6 writes it`]);
        assert.deepEqual(problems(FEBRUARY_30), [`C0801 Activity A1: Expected Finish "${FEBRUARY_30}" isn't a real date`]);
      }
    }
  });
});
