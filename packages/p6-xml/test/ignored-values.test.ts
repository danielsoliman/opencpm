import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { importP6Xml } from "../src/read.ts";
import { activity, calendar, element, p6, scheduleOf, wbs, workTime, type Fields } from "./p6File.ts";

const FEBRUARY_30 = "2027-02-30T08:00:00";
const STARTED = "2027-02-01T08:00:00";
const FINISHED = "2027-02-12T16:00:00";
const SITE = wbs("100", "SITE", "Sitework");

const codesOf = (xml: string) => importP6Xml(xml).diagnostics.map((diagnostic) => diagnostic.code);

type FileWith = (value: string | undefined) => string;

const oneActivity = (fields: Fields) => p6({ inside: SITE + activity("A1", fields) });
const activityWith = (field: string, others: Fields = {}): FileWith => (value) => oneActivity({ ...others, [field]: value });

function ignores(what: string, file: FileWith, { broken, good }: { broken: string; good?: string }) {
  test(what, () => {
    assert.ok(file(broken).includes(`>${broken}<`), `the file doesn't hold ${broken}`);
    assert.deepEqual(scheduleOf(file(broken)), scheduleOf(file(good)));
  });
}

const START_MILESTONE = { Type: "Start Milestone" };
const FINISH_MILESTONE = { Type: "Finish Milestone" };
const LEVEL_OF_EFFORT = { Type: "Level of Effort" };
const IN_PROGRESS = { Status: "In Progress", ActualStartDate: STARTED };
const COMPLETED = { Status: "Completed", ActualStartDate: STARTED, ActualFinishDate: FINISHED };

describe("a value the import doesn't need is ignored, however broken", () => {
  for (const [what, type] of [
    ["a Start Milestone", START_MILESTONE],
    ["a Finish Milestone", FINISH_MILESTONE],
    ["a level of effort that's Not Started", LEVEL_OF_EFFORT],
    ["a level of effort that's In Progress", { ...LEVEL_OF_EFFORT, ...IN_PROGRESS }],
  ] as const) {
    for (const field of ["PlannedDuration", "RemainingDuration"]) {
      for (const broken of ["five", "-8"]) ignores(`${field} "${broken}" on ${what}`, activityWith(field, type), { broken });
    }
  }

  ignores("RemainingDuration on an activity that's Not Started", activityWith("RemainingDuration"), { broken: "five" });
  ignores("RemainingDuration on an activity that's Completed", activityWith("RemainingDuration", COMPLETED), { broken: "five" });

  for (const [what, fields] of [
    ["an activity that's Not Started", {}],
    ["an activity that's In Progress", IN_PROGRESS],
    ["an activity that's Completed", COMPLETED],
  ] as const) {
    for (const broken of ["five", "-8"]) ignores(`AtCompletionDuration "${broken}" on ${what}`, activityWith("AtCompletionDuration", fields), { broken });
  }

  for (const [what, fields, unused] of [
    ["an activity that's Not Started", {}, ["ActualStartDate", "ActualFinishDate"]],
    ["an activity that's In Progress", IN_PROGRESS, ["ActualFinishDate"]],
    ["a milestone that's Not Started", START_MILESTONE, ["ActualStartDate", "ActualFinishDate"]],
    ["a Start Milestone that's Completed", { ...START_MILESTONE, ...COMPLETED }, ["ActualFinishDate"]],
    ["a Finish Milestone that's Completed", { ...FINISH_MILESTONE, ...COMPLETED }, ["ActualStartDate"]],
    ["a level of effort that's Not Started", LEVEL_OF_EFFORT, ["ActualStartDate", "ActualFinishDate"]],
    ["a level of effort that's In Progress", { ...LEVEL_OF_EFFORT, ...IN_PROGRESS }, ["ActualFinishDate"]],
  ] as const) {
    for (const field of unused) ignores(`${field} on February 30, on ${what}`, activityWith(field, fields), { broken: FEBRUARY_30 });
  }

  const REMAINING_LATE_DATES = { RemainingLateStartDate: STARTED, RemainingLateFinishDate: FINISHED };
  for (const date of ["EarlyStartDate", "EarlyFinishDate", "LateStartDate", "LateFinishDate"]) {
    ignores(`${date} on February 30`, activityWith(date), { broken: FEBRUARY_30 });
    ignores(`Remaining${date} on February 30, when P6 stored no other early or late dates`, activityWith(`Remaining${date}`, REMAINING_LATE_DATES), { broken: FEBRUARY_30 });
  }

  ignores("PrimaryConstraintDate with no constraint", activityWith("PrimaryConstraintDate"), { broken: "banana" });
  ignores("PrimaryConstraintDate with As Late As Possible", activityWith("PrimaryConstraintDate", { PrimaryConstraintType: "As Late As Possible" }), { broken: "banana" });

  for (const field of ["SecondaryConstraintDate", "SuspendDate", "ResumeDate"]) ignores(field, activityWith(field), { broken: "banana" });

  for (const broken of ["banana", "-1"]) {
    ignores(`a critical float limit of "${broken}" when critical means Longest Path`, (value) => p6({ project: { CriticalActivityPathType: "Longest Path", CriticalActivityFloatLimit: value } }), { broken });
  }

  ignores("the time on an exception date", (value) => p6({ calendars: calendar("5", "Five day", { exceptions: `<HolidayOrException><Date>${value}</Date></HolidayOrException>` }) }), {
    broken: "2027-03-06T13:37:00",
    good: "2027-03-06T00:00:00",
  });

  ignores(`a color that's only "#"`, (value) => p6({ codes: element("ActivityCodeType", { ObjectId: "71", Name: "Phase" }) + element("ActivityCode", { ObjectId: "710", CodeTypeObjectId: "71", CodeValue: "N", Color: value }) }), { broken: "#" });

  const withEarlierMonday = (hours: string) =>
    p6({ calendars: calendar("5", "Five day").replace("<StandardWorkWeek>", `<StandardWorkWeek><StandardWorkHours><DayOfWeek>Monday</DayOfWeek>${hours}</StandardWorkHours>`) });
  const oneMonday = p6({ calendars: calendar("5", "Five day") });
  ignores("a start off the half hour, on a weekday the calendar holds again later", (start) => (start === undefined ? oneMonday : withEarlierMonday(workTime(start, "11:59:00"))), { broken: "06:10:00" });
  ignores("a finish off the half hour, on a weekday the calendar holds again later", (finish) => (finish === undefined ? oneMonday : withEarlierMonday(workTime("06:00:00", finish))), { broken: "11:50:00" });
});

describe("a Resource calendar nobody uses", () => {
  const withCrane = (crane: string) => p6({ calendars: calendar("5", "Five day") + crane });
  const crane = (options: Parameters<typeof calendar>[2] = {}, name = "Crane") => calendar("62", name, { ...options, type: "Resource" });
  const exceptionOn = (date: string, periods: string) => `<HolidayOrException><Date>${date}</Date>${periods}</HolidayOrException>`;

  ignores("its ObjectId", (objectId = "") => withCrane(crane().replace("<ObjectId>62<", `<ObjectId>${objectId}<`)), { broken: "banana", good: "62" });
  ignores("its name", (name = "") => withCrane(crane({}, name)), { broken: "x".repeat(300), good: "Crane" });
  ignores("its hours per day", (hoursPerDay = "") => withCrane(crane({ hoursPerDay })), { broken: "banana", good: "8.0" });
  ignores("a day of its week", (day = "") => withCrane(crane().replace("Monday", day)), { broken: "Mon", good: "Monday" });
  ignores("a start in its week", (start = "") => withCrane(crane({ day: workTime(start, "15:59:00") })), { broken: "8am", good: "08:00:00" });
  ignores("a finish in its week", (finish = "") => withCrane(crane({ day: workTime("08:00:00", finish) })), { broken: "4pm", good: "15:59:00" });
  ignores("an exception date", (date = "") => withCrane(crane({ exceptions: exceptionOn(date, "") })), { broken: "12/25/2026", good: "2026-12-25T00:00:00" });
  ignores("a start in an exception", (start = "") => withCrane(crane({ exceptions: exceptionOn("2026-12-25T00:00:00", workTime(start, "15:59:00")) })), { broken: "8am", good: "08:00:00" });
  ignores("a finish in an exception", (finish = "") => withCrane(crane({ exceptions: exceptionOn("2026-12-25T00:00:00", workTime("08:00:00", finish)) })), { broken: "4pm", good: "15:59:00" });

  test("only a missing ObjectId is refused", () => {
    assert.deepEqual(codesOf(withCrane(crane().replace("<ObjectId>62</ObjectId>", ""))), ["C0802"]);
  });
});

describe("a value that changes the schedule, and still loads", () => {
  test("a project, WBS or activity name that's too long is cut", () => {
    const long = "x".repeat(300);
    const { project, wbs: nodes, activities } = scheduleOf(p6({ project: { Name: long }, inside: wbs("100", "SITE", long) + activity("A1", { Name: long }) }));
    assert.deepEqual([project.name, nodes[0]?.name, activities[0]?.name].map((name) => name?.length), [100, 100, 120]);
  });

  for (const [what, period] of [["a finish", "<Start>08:00:00</Start>"], ["a start", "<Finish>15:59:00</Finish>"]] as const) {
    test(`a work period without ${what} is dropped (CPM-196)`, () => {
      const [only] = scheduleOf(p6({ calendars: calendar("5", "Five day", { day: `${workTime("06:00:00", "06:59:00")}<WorkTime>${period}</WorkTime>` }) })).calendars;
      assert.deepEqual(only?.week.mon, [{ start: "06:00", end: "07:00" }]);
    });
  }

  test("a WBS whose parent isn't in the file goes to the top (CPM-196)", () => {
    const schedule = scheduleOf(p6({ inside: SITE + wbs("101", "UTIL", "Utilities", "555") + activity("A1") }));
    assert.deepEqual(schedule.wbs.map((node) => node.path), [["SITE"], ["UTIL"]]);
  });

  test("a value other than 1 for Make open-ended activities critical or Use expected finish dates reads as no (CPM-196)", () => {
    const { read } = importP6Xml(p6({ project: { MakeOpenEndedActivitiesCritical: "yes", UseExpectedFinishDates: "yes" }, inside: SITE + activity("A1", { ExpectedFinishDate: FINISHED }) }));
    assert.deepEqual([read?.schedule.project.options.openEndsCritical, read?.expectedFinishesLeftOut.map(({ reason }) => reason)], [false, ["option-off"]]);
  });
});

describe("two items with one ObjectId", () => {
  const phase = (fields: Fields) => element("ActivityCodeType", { ObjectId: "71", Name: "Phase", Scope: "Global", ...fields });
  const north = (fields: Fields) => element("ActivityCode", { ObjectId: "710", CodeTypeObjectId: "71", ...fields });
  const SLAB = activity("A1");

  for (const [what, nodes] of [
    ["different codes", wbs("100", "A", "One") + wbs("100", "B", "Two")],
    ["the same code", wbs("100", "A", "One") + wbs("100", "A", "Two")],
    ["different codes and parents", wbs("50", "P", "Phase") + wbs("100", "A", "One") + wbs("100", "B", "Two", "50")],
    ["a first code that's too long", wbs("100", "A".repeat(41), "One") + wbs("100", "B", "Two")],
  ] as const) {
    test(`two WBS with ${what} are refused as one code used twice`, () => assert.deepEqual(codesOf(p6({ inside: nodes + SLAB })), ["C0502"]));
  }

  test("a bad sequence number on the first of two WBS is refused", () => {
    assert.deepEqual(codesOf(p6({ inside: wbs("100", "A", "One", undefined, "banana") + wbs("100", "B", "Two") + SLAB })), ["C0801"]);
  });

  for (const [field, broken] of [["Length", "0"], ["SequenceNumber", "banana"], ["Name", "x".repeat(41)]] as const) {
    test(`a bad ${field} on the first of two activity codes is ignored, because the second replaces it`, () => {
      assert.deepEqual(scheduleOf(p6({ codes: phase({ [field]: broken }) + phase({ Name: "Area" }) })).codes.map((code) => code.name), ["Area"]);
    });
    test(`a bad ${field} on the second of two activity codes is refused`, () => {
      assert.deepEqual(codesOf(p6({ codes: phase({ Name: "Area" }) + phase({ [field]: broken }) })), ["C0801"]);
    });
  }

  test("an unknown scope on the first of two activity codes is refused", () => {
    assert.deepEqual(codesOf(p6({ codes: phase({ Scope: "banana" }) + phase({ Name: "Area" }) })), ["C0802"]);
  });

  test("two activity code values, two calendars or two activities both come in", () => {
    const schedule = scheduleOf(
      p6({
        codes: phase({}) + north({ CodeValue: "N" }) + north({ CodeValue: "S" }),
        calendars: calendar("5", "Five day") + calendar("5", "Six day"),
        inside: SITE + activity("A1", { ObjectId: "1" }) + activity("A2", { ObjectId: "1" }),
      }),
    );
    assert.deepEqual(schedule.codes[0]?.values.map((value) => value.value), ["N", "S"]);
    assert.deepEqual(schedule.calendars.map((each) => each.name), ["Five day", "Six day"]);
    assert.deepEqual(schedule.activities.map((each) => each.id), ["A1", "A2"]);
  });

  for (const [what, file] of [
    ["activity code values", (first, second) => p6({ codes: phase({}) + north({ CodeValue: "N", Color: first ? "banana" : "" }) + north({ CodeValue: "S", Color: second ? "banana" : "" }) })],
    ["calendars", (first, second) => p6({ calendars: calendar("5", "Five day", { hoursPerDay: first ? "banana" : "8" }) + calendar("5", "Six day", { hoursPerDay: second ? "banana" : "8" }) })],
    ["activities", (first, second) => p6({ inside: SITE + activity("A1", { ObjectId: "1", PlannedDuration: first ? "banana" : "8" }) + activity("A2", { ObjectId: "1", PlannedDuration: second ? "banana" : "8" }) })],
  ] as const satisfies readonly (readonly [string, (firstIsBad: boolean, secondIsBad: boolean) => string])[]) {
    test(`a bad value on either of two ${what} is refused`, () => {
      assert.deepEqual([file(false, false), file(true, false), file(false, true)].map(codesOf), [[], ["C0801"], ["C0801"]]);
    });
  }
});

test("two activities with one Activity ID both come in", () => {
  assert.deepEqual(scheduleOf(p6({ inside: SITE + activity("A1", { Name: "Slab" }) + activity("A1", { Name: "Walls" }) })).activities.map((each) => each.name), ["Slab", "Walls"]);
});
