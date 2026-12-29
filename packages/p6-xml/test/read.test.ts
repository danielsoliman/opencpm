import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parseProject, writeProject, type Activity, type Schedule } from "@opencpm/lang";
import { canonical } from "@opencpm/lang/testkit";
import { calculate } from "../../lang/test/helpers/calculate.ts";
import { importP6Xml, parseXml } from "../src/read.ts";
import { isKept } from "../src/fields.ts";
import { BAD_FILES } from "./badFiles.ts";
import { activity, ACTIVITY_DEFAULTS, calendar, element, nextObjectId, p6, PROJECT_DEFAULTS, read, relationship, scheduleOf, wbs, workTime, type Fields } from "./p6File.ts";

function activityOf(schedule: Schedule, id: string): Activity {
  const found = schedule.activities.find((a) => a.id === id);
  assert.ok(found, `no activity ${id}`);
  return found;
}

function roundTrips(schedule: Schedule) {
  const { schedule: again, diagnostics } = parseProject(writeProject(schedule));
  assert.deepEqual(diagnostics, []);
  assert.ok(again);
  assert.deepEqual(canonical(again), canonical(schedule));
}

const refusedWith = (message: string, place = "") => ({ diagnostics: [{ code: "C0802", where: { path: place }, message }] });

const codesOf = (xml: string) => importP6Xml(xml).diagnostics.map((d) => d.code);

describe("units", () => {
  test("durations, remaining durations and lags come in hours and become minutes", () => {
    const first = nextObjectId;
    const schedule = scheduleOf(
      p6({
        inside: `${wbs("100", "SITE", "Sitework")}${activity("A1", { PlannedDuration: "12.5" })}${activity("A2", {
          Status: "In Progress",
          ActualStartDate: "2027-02-01T08:00:00",
          PlannedDuration: "40.0",
          RemainingDuration: "7.25",
        })}${relationship(first, first + 1, "Start to Start", "-4.5")}`,
      }),
    );
    const a1 = activityOf(schedule, "A1");
    assert.ok(a1.kind === "activity");
    assert.equal(a1.duration, 750);
    const a2 = activityOf(schedule, "A2");
    assert.ok(a2.kind === "activity" && a2.progress.status === "in-progress");
    assert.equal(a2.duration, 2400);
    assert.equal(a2.progress.remaining, 435);
    assert.deepEqual(a2.predecessors, [{ id: "A1", type: "SS", lag: -270 }]);
  });

  for (const [how, value] of [
    ["left out", undefined],
    ["empty", ""],
  ] as const) {
    test(`a Planned Duration, Remaining Duration or Lag ${how} stops the load, naming the activities`, () => {
      const first = nextObjectId;
      const inProgress = { Status: "In Progress", ActualStartDate: "2027-02-01T08:00:00" };
      const inside =
        wbs("100", "SITE", "Sitework") +
        activity("A1", { PlannedDuration: value }) +
        activity("A2", { ...inProgress, RemainingDuration: value }) +
        relationship(first, first + 1, "Finish to Start", "MISSING").replace("<Lag>MISSING</Lag>", value === undefined ? "" : "<Lag/>");
      const result = importP6Xml(p6({ inside }));
      assert.equal(result.read, undefined);
      assert.deepEqual(result.diagnostics, [
        { code: "C0801", where: { path: "Project.Activity[0].PlannedDuration" }, message: "Activity A1: it has no Planned Duration" },
        { code: "C0801", where: { path: "Project.Activity[1].RemainingDuration" }, message: "Activity A2: it has no Remaining Duration" },
        { code: "C0801", where: { path: "Project.Relationship[0].Lag" }, message: "Relationship A1 to A2: it has no Lag" },
      ]);
    });
  }

  test("every work period's finish gains one minute, in the week and in a work exception", () => {
    const day = `${workTime("06:00:00", "15:59:00")}${workTime("16:00:00", "16:29:00")}${workTime("18:00:00", "22:29:00")}`;
    const schedule = scheduleOf(
      p6({
        calendars:
          calendar("5", "Two shift", {
            day,
            exceptions: `<HolidayOrException><Date>2027-03-06T00:00:00</Date>${day}</HolidayOrException>`,
          }) + calendar("6", "Around the clock", { hoursPerDay: "24.0", day: workTime("00:00:00", "23:59:00") }),
      }),
    );
    const periods = [
      { start: "06:00", end: "16:00" },
      { start: "16:00", end: "16:30" },
      { start: "18:00", end: "22:30" },
    ];
    assert.deepEqual(schedule.calendars[0]?.week.mon, periods);
    assert.deepEqual(schedule.calendars[0]?.exceptions, [{ date: "2027-03-06", kind: "work", periods }]);
    assert.deepEqual(schedule.calendars[1]?.week.fri, [{ start: "00:00", end: "24:00" }]);
    assert.deepEqual(schedule.calendars[1]?.week.sat, []);
  });

  test("a finish P6 wouldn't write, like 22:30, also gains the minute and lands off the half hour", () => {
    const { diagnostics } = importP6Xml(p6({ calendars: calendar("5", "Late", { day: workTime("18:00:00", "22:30:00") }) }));
    assert.deepEqual(
      diagnostics.map((d) => [d.code, d.where]),
      [0, 1, 2, 3, 4].map((day) => ["C0801", { path: `Calendar[0].StandardWorkWeek.StandardWorkHours[${day}].WorkTime[0].Finish` }]),
    );
  });

  test("CPM-165: a project, WBS or activity name longer than P6 Professional holds loads cut to the limit, and the full name is listed", () => {
    const names = { project: "P".repeat(255), wbs: "W".repeat(101), activity: `${"A".repeat(120)}, level 2 east` };
    const { schedule, shortenedNames } = read(
      p6({
        project: { Name: names.project },
        inside: `${wbs("100", "SITE", "Sitework")}${wbs("101", "UTIL", names.wbs, "100")}${activity("A1", { Name: names.activity })}${activity("A2", { Name: "x".repeat(120) })}`,
      }),
    );
    assert.equal(schedule.project.name, "P".repeat(100));
    assert.deepEqual(
      schedule.wbs.map((node) => node.name),
      ["Sitework", "W".repeat(100)],
    );
    assert.equal(activityOf(schedule, "A1").name, "A".repeat(120));
    assert.equal(activityOf(schedule, "A2").name, "x".repeat(120));
    assert.deepEqual(shortenedNames, [
      { of: "project", id: "7001", fullName: names.project, keptLength: 100 },
      { of: "wbs", id: "SITE.UTIL", fullName: names.wbs, keptLength: 100 },
      { of: "activity", id: "A1", fullName: names.activity, keptLength: 120 },
    ]);
    roundTrips(schedule);
  });

  test("CPM-165: a cut never splits an emoji, which P6 counts as two characters", () => {
    const fullName = `${"x".repeat(119)}\u{1F3D7} crane`;
    const { schedule, shortenedNames } = read(p6({ inside: `${wbs("100", "SITE", "Sitework")}${activity("A1", { Name: fullName })}` }));
    assert.equal(activityOf(schedule, "A1").name, "x".repeat(119));
    assert.deepEqual(shortenedNames, [{ of: "activity", id: "A1", fullName, keptLength: 119 }]);
  });

  test("a calendar under 1 hour per day stops the load with C0801 at the calendar (CPM-173)", () => {
    const { read, diagnostics } = importP6Xml(p6({ calendars: calendar("5", "Half Hour", { hoursPerDay: "0.5" }) }));
    assert.equal(read, undefined);
    assert.deepEqual(diagnostics.map((d) => [d.code, d.where]), [["C0801", { path: "Calendar[0].HoursPerDay" }]]);
  });

  test("a WBS code or an Activity ID over P6's limit, or a period off the half hour, stops the load with C0801", () => {
    const where = (xml: string) => importP6Xml(xml).diagnostics.map((d) => [d.code, d.where]);
    const long = "X".repeat(41);
    assert.deepEqual(where(p6({ inside: `${wbs("100", long, "Sitework")}${activity("A1", { WBSObjectId: "99" })}` })), [["C0801", { path: "Project.WBS[0].Code" }]]);
    assert.deepEqual(where(p6({ inside: `${wbs("100", "SITE", "Sitework")}${activity(long)}` })), [["C0801", { path: "Project.Activity[0].Id" }]]);
    assert.deepEqual(
      where(p6({ calendars: calendar("5", "Quarter past", { day: workTime("07:15:00", "15:59:00") }) })),
      [0, 1, 2, 3, 4].map((day) => ["C0801", { path: `Calendar[0].StandardWorkWeek.StandardWorkHours[${day}].WorkTime[0].Start` }]),
    );
  });

  test("seconds on a P6 date are dropped", () => {
    const schedule = scheduleOf(
      p6({ inside: `${wbs("100", "SITE", "Sitework")}${activity("A1", { Status: "In Progress", ActualStartDate: "2027-02-01T08:00:25", RemainingDuration: "8.0" })}` }),
    );
    const a1 = activityOf(schedule, "A1");
    assert.ok(a1.kind === "activity" && a1.progress.status === "in-progress");
    assert.equal(a1.progress.actualStart, "2027-02-01T08:00");
  });
});

describe("calendars", () => {
  test("HoursPerDay, the name, holidays and work exceptions", () => {
    const exceptions =
      `<HolidayOrException><Date>2027-05-31T00:00:00</Date><WorkTime/></HolidayOrException>` +
      `<HolidayOrException><Date>2027-03-06T00:00:00</Date>${workTime("07:00:00", "14:59:00")}</HolidayOrException>`;
    const schedule = scheduleOf(p6({ calendars: calendar("5", "5x10, with holidays", { hoursPerDay: "10.0", exceptions }) }));
    const [only] = schedule.calendars;
    assert.ok(only);
    assert.equal(only.id, "5x10-with-holidays");
    assert.equal(only.name, "5x10, with holidays");
    assert.equal(only.hoursPerDay, 10);
    assert.deepEqual(only.exceptions, [
      { date: "2027-05-31", kind: "holiday" },
      { date: "2027-03-06", kind: "work", periods: [{ start: "07:00", end: "15:00" }] },
    ]);
  });

  test("activities and the project point at calendars by ID; names that slug alike get -2", () => {
    const schedule = scheduleOf(
      p6({
        calendars: calendar("5", "Standard") + calendar("6", "standard"),
        project: { ActivityDefaultCalendarObjectId: "6" },
        inside: `${wbs("100", "SITE", "Sitework")}${activity("A1")}${activity("A2", { CalendarObjectId: "6" })}`,
      }),
    );
    assert.deepEqual(
      schedule.calendars.map((c) => c.id),
      ["standard", "standard-2"],
    );
    assert.equal(schedule.project.calendar, "standard-2");
    assert.equal(activityOf(schedule, "A1").calendar, "standard");
    assert.equal(activityOf(schedule, "A2").calendar, "standard-2");
    roundTrips(schedule);
  });

  test("Type Global reads as global and Project as project, at the top level and inside the project", () => {
    const schedule = scheduleOf(
      p6({
        calendars: calendar("5", "Global five") + calendar("6", "Top-level project", { type: "Project" }),
        inside: `${calendar("8", "Inside project", { type: "Project" })}${wbs("100", "SITE", "Sitework")}${activity("A1")}`,
      }),
    );
    assert.deepEqual(
      schedule.calendars.map(({ id, scope }) => [id, scope]),
      [
        ["global-five", "global"],
        ["top-level-project", "project"],
        ["inside-project", "project"],
      ],
    );
  });

  test("Resource calendars no activity uses load, aren't brought in, and are listed by name in file order; one read first takes no calendar ID", () => {
    const { schedule, resourceCalendars } = read(
      p6({ calendars: calendar("61", "5x8, with holidays", { type: "Resource" }) + calendar("5", "5x8, with holidays") + calendar("62", "Crew 2", { type: "Resource" }) }),
    );
    assert.deepEqual(
      schedule.calendars.map((c) => c.id),
      ["5x8-with-holidays"],
    );
    assert.deepEqual(resourceCalendars, ["5x8, with holidays", "Crew 2"]);
  });

  test("an activity or the project's default calendar on a Resource calendar stops the load, naming it and CPM-80", () => {
    const calendars = calendar("5", "Standard") + calendar("62", "Crew 2", { type: "Resource" });
    assert.deepEqual(
      importP6Xml(p6({ calendars, inside: `${wbs("100", "SITE", "Sitework")}${activity("A1020", { CalendarObjectId: "62" })}` })),
      refusedWith('Activity A1020: its calendar "Crew 2" is a Resource calendar, which isn\'t in OpenCPM yet (CPM-80)', "Project.Activity[0].CalendarObjectId"),
    );
    assert.deepEqual(
      importP6Xml(p6({ calendars, project: { ActivityDefaultCalendarObjectId: "62" } })),
      refusedWith('Project 7001: its default calendar "Crew 2" is a Resource calendar, which isn\'t in OpenCPM yet (CPM-80)', "Project.ActivityDefaultCalendarObjectId"),
    );
  });

  test("a second work week in one calendar is ignored", () => {
    const oneWeek = calendar("5", "Standard");
    const second = `<StandardWorkWeek><StandardWorkHours><DayOfWeek>Monday</DayOfWeek>${workTime("10:00:00", "11:59:00")}</StandardWorkHours></StandardWorkWeek>`;
    assert.deepEqual(scheduleOf(p6({ calendars: oneWeek.replace("</Calendar>", `${second}</Calendar>`) })).calendars, scheduleOf(p6({ calendars: oneWeek })).calendars);
  });

  test("a calendar with no Type reads as project", () => {
    assert.deepEqual(
      scheduleOf(p6({ calendars: calendar("5", "Untyped", { type: null }) })).calendars.map((c) => c.scope),
      ["project"],
    );
  });
});

describe("WBS", () => {
  test("each node's own code is one level of its path; the project's own node is the root", () => {
    const schedule = scheduleOf(
      p6({
        inside:
          wbs("100", "BLDG A", "Building A") +
          wbs("101", "FDN", "Foundations", "100") +
          wbs("102", "STR", "Structure", "100") +
          activity("A1", { WBSObjectId: "101" }) +
          activity("A2", { WBSObjectId: "99" }),
      }),
    );
    assert.deepEqual(schedule.wbs, [
      { path: ["BLDG A"], name: "Building A", sortOrder: 1 },
      { path: ["BLDG A", "FDN"], name: "Foundations", sortOrder: 1 },
      { path: ["BLDG A", "STR"], name: "Structure", sortOrder: 1 },
    ]);
    assert.deepEqual(activityOf(schedule, "A1").wbs, ["BLDG A", "FDN"]);
    assert.deepEqual(activityOf(schedule, "A2").wbs, []);
    roundTrips(schedule);
  });

  test("a missing code becomes the first unused _1, _2 among its siblings", () => {
    const schedule = scheduleOf(
      p6({
        inside:
          wbs("100", "SITE", "Sitework") +
          wbs("101", undefined, "No code one", "100") +
          wbs("102", "_2", "Coded _2", "100") +
          wbs("103", undefined, "No code two", "100") +
          wbs("104", undefined, "Top, no code") +
          activity("A1", { WBSObjectId: "103" }),
      }),
    );
    assert.deepEqual(
      schedule.wbs.map((node) => node.path),
      [["SITE"], ["SITE", "_1"], ["SITE", "_2"], ["SITE", "_3"], ["_1"]],
    );
    assert.deepEqual(activityOf(schedule, "A1").wbs, ["SITE", "_3"]);
    roundTrips(schedule);
  });

  test("two siblings with one code stop the import with C0502, naming both (CPM-172)", () => {
    const inside = wbs("100", "X", "Slab") + wbs("101", "X", "Footings") + activity("A1") + activity("A2", { WBSObjectId: "101" });
    assert.deepEqual(importP6Xml(p6({ inside })), {
      diagnostics: [{ code: "C0502", where: { path: "Project.WBS[1].Code" }, message: 'WBS X: two WBS side by side have this code, "Slab" and "Footings"' }],
    });
  });

  test("one code under two parents is two nodes", () => {
    const inside = wbs("100", "NORTH", "North") + wbs("101", "SOUTH", "South") + wbs("102", "X", "Slab", "100") + wbs("103", "X", "Footings", "101") + activity("A1", { WBSObjectId: "103" });
    const schedule = scheduleOf(p6({ inside }));
    assert.deepEqual(schedule.wbs.map(({ path, name }) => [path, name]), [[["NORTH"], "North"], [["SOUTH"], "South"], [["NORTH", "X"], "Slab"], [["SOUTH", "X"], "Footings"]]);
    roundTrips(schedule);
  });

  test("each node's SequenceNumber is its sort order; a node with none has none", () => {
    const schedule = scheduleOf(
      p6({
        inside:
          wbs("100", "SITE", "Sitework", undefined, "30") +
          wbs("101", "BLDG", "Building", undefined, "-5") +
          wbs("102", "UTIL", "Utilities", "100", null) +
          activity("A1", { WBSObjectId: "102" }),
      }),
    );
    assert.deepEqual(
      schedule.wbs.map((node) => [node.path.join("."), node.sortOrder]),
      [
        ["SITE", 30],
        ["BLDG", -5],
        ["SITE.UTIL", undefined],
      ],
    );
    assert.equal("sortOrder" in schedule.wbs[2]!, false);
    roundTrips(schedule);
  });

  test("a code holding . or the separator stops the load with C0509", () => {
    assert.deepEqual(codesOf(p6({ inside: `${wbs("100", "PH.1", "Phase 1")}${activity("A1")}` })), ["C0509"]);
    assert.deepEqual(codesOf(p6({ project: { WBSCodeSeparator: "-" }, inside: `${wbs("100", "PH-1", "Phase 1")}${activity("A1")}` })), ["C0509"]);
  });

  test("a missing WBSCodeSeparator means . and a given one is kept", () => {
    assert.equal(scheduleOf(p6({})).project.wbsSeparator, ".");
    const schedule = scheduleOf(p6({ project: { WBSCodeSeparator: "/" } }));
    assert.equal(schedule.project.wbsSeparator, "/");
    roundTrips(schedule);
  });
});

describe("activity types and constraints", () => {
  test("each P6 type maps to OpenCPM's; Resource Dependent is read as an activity and recorded", () => {
    const result = read(
      p6({
        inside:
          wbs("100", "SITE", "Sitework") +
          activity("T1") +
          activity("R1", { Type: "Resource Dependent" }) +
          activity("S1", { Type: "Start Milestone", PlannedDuration: "0.0", RemainingDuration: "0.0" }) +
          activity("F1", { Type: "Finish Milestone", PlannedDuration: "0.0", RemainingDuration: "0.0" }) +
          activity("L1", { Type: "Level of Effort" }),
      }),
    );
    const kinds = result.schedule.activities.map((a) => (a.kind === "milestone" ? `milestone ${a.edge}` : a.kind));
    assert.deepEqual(kinds, ["activity", "activity", "milestone start", "milestone finish", "level-of-effort"]);
    assert.deepEqual(result.activities.get("R1")?.limitations, ["resource-dependent"]);
    assert.deepEqual(result.activities.get("T1")?.limitations, []);
    roundTrips(result.schedule);
  });

  test("a WBS Summary activity stops the load, naming it", () => {
    assert.deepEqual(
      importP6Xml(p6({ inside: `${wbs("100", "SITE", "Sitework")}${activity("WS1", { Type: "WBS Summary" })}` })),
      refusedWith("Activity WS1: it's a WBS Summary activity, which OpenCPM doesn't have. OpenCPM rolls up every WBS by itself.", "Project.Activity[0].Type"),
    );
  });

  test("primary constraints map to OpenCPM's names", () => {
    const kinds: [string, string][] = [
      ["Start On", "start-on"],
      ["Start On or Before", "start-on-or-before"],
      ["Start On or After", "start-on-or-after"],
      ["Finish On", "finish-on"],
      ["Finish On or Before", "finish-on-or-before"],
      ["Finish On or After", "finish-on-or-after"],
    ];
    const inside =
      wbs("100", "SITE", "Sitework") +
      kinds.map(([p6Kind], i) => activity(`C${i}`, { PrimaryConstraintType: p6Kind, PrimaryConstraintDate: "2027-04-05T08:00:00" })).join("") +
      activity("ALAP", { PrimaryConstraintType: "As Late As Possible" });
    const schedule = scheduleOf(p6({ inside }));
    kinds.forEach(([, kind], i) => assert.deepEqual(activityOf(schedule, `C${i}`).constraint, { kind, at: "2027-04-05T08:00" }));
    assert.deepEqual(activityOf(schedule, "ALAP").constraint, { kind: "as-late-as-possible" });
    roundTrips(schedule);
  });

  test("a mandatory constraint stops the load with C0902, a secondary one with C0901", () => {
    const inside = (fields: Fields) => `${wbs("100", "SITE", "Sitework")}${activity("A1", fields)}`;
    assert.deepEqual(codesOf(p6({ inside: inside({ PrimaryConstraintType: "Mandatory Start", PrimaryConstraintDate: "2027-04-05T08:00:00" }) })), ["C0902"]);
    assert.deepEqual(codesOf(p6({ inside: inside({ PrimaryConstraintType: "Mandatory Finish", PrimaryConstraintDate: "2027-04-05T16:00:00" }) })), ["C0902"]);
    assert.deepEqual(
      codesOf(p6({ inside: inside({ SecondaryConstraintType: "Finish On or Before", SecondaryConstraintDate: "2027-04-05T16:00:00" }) })),
      ["C0901"],
    );
    const result = importP6Xml(p6({ inside: inside({ SecondaryConstraintType: "Finish On or Before", SecondaryConstraintDate: "2027-04-05T16:00:00" }) }));
    assert.equal(result.read, undefined);
    assert.deepEqual(result.diagnostics[0]?.where, { path: "Project.Activity[0].SecondaryConstraintType" });
  });
});

describe("a constraint on a level of effort", () => {
  const site = wbs("100", "SITE", "Sitework");
  const levelOfEffort = (id: string, fields: Fields) => activity(id, { Type: "Level of Effort", ...fields });
  const SECONDARY = { SecondaryConstraintType: "Finish On or Before", SecondaryConstraintDate: "2027-06-30T16:00:00" };
  const MANDATORY = { PrimaryConstraintType: "Mandatory Start", PrimaryConstraintDate: "2027-04-05T08:00:00" };
  const LATE = { PrimaryConstraintType: "As Late As Possible" };
  const COMPLETE = { Status: "Completed", ActualStartDate: "2027-01-11T08:00:00", ActualFinishDate: "2027-01-15T16:00:00" };

  test("AC 2: a primary, a secondary or a mandatory one is left out and listed, by Activity ID and primary before secondary", () => {
    const { schedule, constraintsLeftOut } = read(
      p6({
        inside:
          site +
          levelOfEffort("L4", { ...COMPLETE, ...MANDATORY }) +
          levelOfEffort("L3", LATE) +
          levelOfEffort("L2", SECONDARY) +
          levelOfEffort("L1", { ...MANDATORY, ...SECONDARY }) +
          levelOfEffort("L0", {}) +
          activity("A1", { PrimaryConstraintType: "Start On", PrimaryConstraintDate: "2027-04-05T08:00:00" }),
      }),
    );
    assert.deepEqual(constraintsLeftOut, [
      { id: "L1", constraint: "Mandatory Start", date: "2027-04-05T08:00" },
      { id: "L1", constraint: "Finish On or Before", date: "2027-06-30T16:00" },
      { id: "L2", constraint: "Finish On or Before", date: "2027-06-30T16:00" },
      { id: "L3", constraint: "As Late As Possible" },
      { id: "L4", constraint: "Mandatory Start", date: "2027-04-05T08:00" },
    ]);
    const constrained = schedule.activities.filter((a) => "constraint" in a).map((a) => a.id);
    assert.deepEqual(constrained, ["A1"]);
    roundTrips(schedule);
  });

  test("AC 2: the same secondary and mandatory ones on ordinary work still stop the import, and only there", () => {
    const inside = site + levelOfEffort("L1", { ...MANDATORY, ...SECONDARY }) + activity("A1", { ...MANDATORY, ...SECONDARY });
    assert.deepEqual(
      importP6Xml(p6({ inside })).diagnostics.map(({ code, where }) => [code, where]),
      [
        ["C0901", { path: "Project.Activity[1].SecondaryConstraintType" }],
        ["C0902", { path: "Project.Activity[1].PrimaryConstraintType" }],
      ],
    );
  });

  for (const which of ["Primary", "Secondary"] as const) {
    test(`a ${which} Constraint Date that isn't a date stops the import`, () => {
      const problems = (date: string) =>
        importP6Xml(p6({ inside: site + levelOfEffort("L1", { [`${which}ConstraintType`]: "Start On", [`${which}ConstraintDate`]: date }) })).diagnostics.map(({ code, message }) => `${code} ${message}`);
      assert.deepEqual(problems("banana"), [`C0802 Activity L1: ${which} Constraint Date "banana" isn't a date as P6 writes it`]);
      assert.deepEqual(problems("2027-02-30T08:00:00"), [`C0801 Activity L1: ${which} Constraint Date "2027-02-30T08:00:00" isn't a real date`]);
    });
  }
});

describe("progress", () => {
  test("in progress and complete, by type", () => {
    const schedule = scheduleOf(
      p6({
        inside:
          wbs("100", "SITE", "Sitework") +
          activity("IP", { Status: "In Progress", ActualStartDate: "2027-02-01T08:00:00", RemainingDuration: "4.0" }) +
          activity("CP", { Status: "Completed", ActualStartDate: "2027-01-05T08:00:00", ActualFinishDate: "2027-01-08T16:00:00", RemainingDuration: "0.0" }) +
          activity("SM", { Type: "Start Milestone", Status: "Completed", ActualStartDate: "2027-01-04T08:00:00", PlannedDuration: "0.0" }) +
          activity("FM", { Type: "Finish Milestone", Status: "Completed", ActualFinishDate: "2027-01-29T16:00:00", PlannedDuration: "0.0" }) +
          activity("FS", { Type: "Finish Milestone", Status: "Completed", ActualStartDate: "2027-01-22T16:00:00", ActualFinishDate: "2027-01-22T16:00:00", PlannedDuration: "0.0" }) +
          activity("LP", { Type: "Level of Effort", Status: "In Progress", ActualStartDate: "2027-01-04T08:00:00" }),
      }),
    );
    assert.deepEqual(activityOf(schedule, "IP").progress, { status: "in-progress", actualStart: "2027-02-01T08:00", remaining: 240 });
    assert.deepEqual(activityOf(schedule, "CP").progress, { status: "complete", actualStart: "2027-01-05T08:00", actualFinish: "2027-01-08T16:00" });
    assert.deepEqual(activityOf(schedule, "SM").progress, { status: "complete", at: "2027-01-04T08:00" });
    assert.deepEqual(activityOf(schedule, "FM").progress, { status: "complete", at: "2027-01-29T16:00" });
    assert.deepEqual(activityOf(schedule, "FS").progress, { status: "complete", at: "2027-01-22T16:00" });
    assert.deepEqual(activityOf(schedule, "LP").progress, { status: "in-progress", actualStart: "2027-01-04T08:00" });
    roundTrips(schedule);
  });
});

describe("the project and its options", () => {
  test("a file without a project ID is refused", () => {
    assert.deepEqual(importP6Xml(p6({ project: { Id: undefined } })), refusedWith('Project "Clinic Addition": it has no Project ID', "Project.Id"));
  });

  test("a project ID longer than 40 characters or holding a line break is refused", () => {
    for (const [id, shown] of [["x".repeat(41), "x".repeat(41)], ["July\n17", String.raw`"July\n17"`]] as const) {
      assert.deepEqual(importP6Xml(p6({ project: { Id: id } })), refusedWith(`Project ${shown}: a Project ID has to be 1 to 40 characters on one line`, "Project.Id"), id);
    }
    assert.equal(scheduleOf(p6({ project: { Id: "x".repeat(40) } })).project.id, "x".repeat(40));
  });

  test("name, start, data date, project calendar and options", () => {
    const { project } = scheduleOf(p6({}));
    assert.deepEqual(project, {
      name: "Clinic Addition",
      id: "7001",
      start: "2027-01-04T00:00",
      dataDate: "2027-03-01T00:00",
      calendar: "5x8-with-holidays",
      options: {
        outOfSequence: "progress-override",
        lagCalendar: "predecessor",
        ssLagFrom: "early-start",
        totalFloat: "finish",
        critical: { kind: "float-at-most", threshold: 4800 },
        openEndsCritical: true,
      },
      wbsSeparator: ".",
    });
  });

  test("every option value maps", () => {
    const options = (project: Fields) => scheduleOf(p6({ project })).project.options;
    assert.equal(options({ OutOfSequenceScheduleType: "Retained Logic" }).outOfSequence, "retained-logic");
    assert.equal(options({ OutOfSequenceScheduleType: "Actual Dates" }).outOfSequence, "actual-dates");
    assert.equal(options({ RelationshipLagCalendar: "Successor Activity Calendar" }).lagCalendar, "successor");
    assert.equal(options({ RelationshipLagCalendar: "24 Hour Calendar" }).lagCalendar, "24-hour");
    assert.equal(options({ RelationshipLagCalendar: "Project Default Calendar" }).lagCalendar, "project-default");
    assert.equal(options({ StartToStartLagCalculationType: "0" }).ssLagFrom, "actual-start");
    assert.equal(options({ ComputeTotalFloatType: "Start Float = Late Start - Early Start" }).totalFloat, "start");
    assert.equal(options({ ComputeTotalFloatType: "Smallest of Start Float and Finish Float" }).totalFloat, "smallest");
    assert.deepEqual(options({ CriticalActivityPathType: "Longest Path" }).critical, { kind: "longest-path" });
    assert.equal(options({ MakeOpenEndedActivitiesCritical: "0" }).openEndsCritical, false);
  });

  test("Critical Float with no float limit, as a real export writes it, reads as Total Float at most 0", () => {
    assert.deepEqual(scheduleOf(p6({ project: { CriticalActivityFloatLimit: undefined } })).project.options.critical, { kind: "float-at-most", threshold: 0 });
  });

  test("a Must Finish By date becomes finish-by", () => {
    assert.equal(scheduleOf(p6({ project: { MustFinishByDate: "2028-06-30T16:00:00" } })).project.finishBy, "2028-06-30T16:00");
  });
});

describe("a file that would lose or misread something is refused, saying what is wrong and where", () => {
  const site = wbs("100", "SITE", "Sitework");
  const one = (fields: Fields) => p6({ inside: `${site}${activity("A1", fields)}` });
  const linked = (predecessor: number, successor: number, projects: { predecessor?: string; successor?: string } = {}) =>
    p6({ inside: `${site}${activity("A1", { ObjectId: "501" })}${relationship(predecessor, successor, "Finish to Start", "0.0", projects)}` });
  const codes =
    element("ActivityCodeType", { Name: "Phase", ObjectId: "700", Scope: "Global" }) +
    element("ActivityCodeType", { Name: "Area", ObjectId: "710", Scope: "Global" }) +
    element("ActivityCode", { CodeTypeObjectId: "700", CodeValue: "N", ObjectId: "701" }) +
    element("ActivityCode", { CodeTypeObjectId: "710", CodeValue: "N", ObjectId: "711" });
  const coded = (type: string, value: string) =>
    p6({ codes, inside: `${site}${element("Activity", { ...ACTIVITY_DEFAULTS, Id: "A1", Name: "Pour", ObjectId: "501" }, element("Code", { TypeObjectId: type, ValueObjectId: value }))}` });
  const startingAt = (start: string) => p6({ calendars: calendar("5", "Days", { day: workTime(start, "15:59:00") }) });

  const refused: [string, string, string, string?][] = [
    ["a second project", p6({}).replace("</APIBusinessObjects>", `${element("Project", { ...PROJECT_DEFAULTS, Id: "7002" })}</APIBusinessObjects>`), "This file holds 2 projects, and OpenCPM imports one at a time. Export one project from P6."],
    ["no project", "<APIBusinessObjects><Currency/></APIBusinessObjects>", "This file holds no P6 project. Export the project from P6 as XML."],
    ["a second root element", `${p6({})}<Extra/>`, "This isn't a P6 XML file. Export the project from P6 as XML."],
    ["a relationship from an activity in another project", linked(999, 501, { predecessor: "777" }), "Relationship to A1: its predecessor is in another project", "Project.Relationship[0].PredecessorActivityObjectId"],
    ["a relationship to an activity in another project", linked(501, 999, { successor: "777" }), "Relationship from A1: its successor is in another project", "Project.Relationship[0].SuccessorActivityObjectId"],
    ["a relationship from an activity of this project that isn't in the file", linked(999, 501), "Relationship to A1: its predecessor isn't in this file (ObjectId 999). Export the project from P6 again.", "Project.Relationship[0].PredecessorActivityObjectId"],
    ["a relationship to an activity of this project that isn't in the file", linked(501, 999), "Relationship from A1: its successor isn't in this file (ObjectId 999). Export the project from P6 again.", "Project.Relationship[0].SuccessorActivityObjectId"],
    ["relationships and no activities", p6({ inside: `${site}${relationship(501, 502, "Finish to Start")}` }), "This P6 XML file has relationships but no activities. Export it from P6 again."],
    ["an activity on a WBS node that isn't in the file", one({ WBSObjectId: "555" }), "Activity A1: its WBS isn't in this file (ObjectId 555). Export the project from P6 again.", "Project.Activity[0].WBSObjectId"],
    ["an activity on a calendar that isn't in the file", one({ CalendarObjectId: "55" }), "Activity A1: its calendar isn't in this file (ObjectId 55). Export the project from P6 again.", "Project.Activity[0].CalendarObjectId"],
    ["an activity code of a type that isn't in the file", coded("999", "701"), "Activity A1: one of its activity codes isn't in this file (ObjectId 999). Export the project from P6 again.", "Project.Activity[0].Code[0].TypeObjectId"],
    ["an activity code with a value that isn't in the file", coded("700", "999"), 'Activity A1: its value for activity code "Phase" isn\'t in this file (ObjectId 999). Export the project from P6 again.', "Project.Activity[0].Code[0].ValueObjectId"],
    ["an activity code whose value belongs to another code type", coded("710", "701"), 'Activity A1: it has value "N" under activity code "Area", but that value belongs to activity code "Phase"', "Project.Activity[0].Code[0].ValueObjectId"],
    ["a WBS node under itself", p6({ inside: `${wbs("100", "A", "One", "200")}${wbs("200", "B", "Two", "100")}` }), 'WBS "One": it sits under itself. Export the project from P6 again.', "Project.WBS[0].ParentObjectId"],
    ["a date with a time zone", p6({ project: { DataDate: "2027-03-01T00:00:00Z" } }), 'Project 7001: Data Date "2027-03-01T00:00:00Z" isn\'t a date as P6 writes it', "Project.DataDate"],
    ["a date with something before it", p6({ project: { DataDate: "12027-03-01T00:00:00" } }), 'Project 7001: Data Date "12027-03-01T00:00:00" isn\'t a date as P6 writes it', "Project.DataDate"],
    ["a time with something before it", startingAt("108:00:00"), `Calendar "Days", Monday: the work period start "108:00:00" isn't a time as P6 writes it`, "Calendar[0].StandardWorkWeek.StandardWorkHours[0].WorkTime[0].Start"],
    ["a time that isn't one", startingAt("8am"), `Calendar "Days", Monday: the work period start "8am" isn't a time as P6 writes it`, "Calendar[0].StandardWorkWeek.StandardWorkHours[0].WorkTime[0].Start"],
    ["a milestone in progress", one({ Type: "Start Milestone", Status: "In Progress", ActualStartDate: "2027-02-01T08:00:00" }), "Activity A1: a milestone can't be In Progress", "Project.Activity[0].Status"],
    ["a complete activity with no actual finish", one({ Status: "Completed", ActualStartDate: "2027-02-01T08:00:00" }), "Activity A1: it's Completed and has no Actual Finish", "Project.Activity[0].ActualFinishDate"],
    ["a started activity with no actual start", one({ Status: "In Progress" }), "Activity A1: it's In Progress and has no Actual Start", "Project.Activity[0].ActualStartDate"],
  ];
  for (const [what, xml, message, place] of refused) {
    test(what, () => assert.deepEqual(importP6Xml(xml), refusedWith(message, place)));
  }

  test("a WBS Summary activity after a mandatory constraint is the only one reported", () => {
    const inside = `${site}${activity("A1", { PrimaryConstraintType: "Mandatory Start", PrimaryConstraintDate: "2027-04-05T08:00:00" })}${activity("WS1", { Type: "WBS Summary" })}`;
    assert.deepEqual(importP6Xml(p6({ inside })), refusedWith("Activity WS1: it's a WBS Summary activity, which OpenCPM doesn't have. OpenCPM rolls up every WBS by itself.", "Project.Activity[1].Type"));
  });

  test("a mandatory constraint, a secondary constraint and a WBS code holding the separator each name the element", () => {
    const inside = `${wbs("100", "SITE.A", "Sitework")}${activity("A1", { PrimaryConstraintType: "Mandatory Start", SecondaryConstraintType: "Finish On" })}`;
    assert.deepEqual(importP6Xml(p6({ inside })).diagnostics, [
      { code: "C0509", where: { path: "Project.WBS[0].Code" }, message: 'WBS "Sitework": the WBS code "SITE.A" can\'t have a "." in it' },
      { code: "C0901", where: { path: "Project.Activity[0].SecondaryConstraintType" }, message: 'Activity A1: it has a Secondary Constraint, "Finish On", which isn\'t in OpenCPM yet (CPM-22)' },
      { code: "C0902", where: { path: "Project.Activity[0].PrimaryConstraintType" }, message: "Activity A1: Mandatory Start isn't in OpenCPM yet (CPM-22)" },
    ]);
  });
});

describe("recorded per activity", () => {
  test("suspend and resume, the stored P6 dates and durations, and the ObjectId", () => {
    const result = read(
      p6({
        inside:
          wbs("100", "SITE", "Sitework") +
          element("Activity", {
            ...ACTIVITY_DEFAULTS,
            Id: "E1",
            Name: "Expected",
            ObjectId: "4242",
            ExpectedFinishDate: "2027-03-12T16:00:00",
            EarlyStartDate: "2027-03-01T08:00:00",
            EarlyFinishDate: "2027-03-01T16:00:00",
            LateStartDate: "2027-03-08T08:00:00",
            LateFinishDate: "2027-03-08T16:00:00",
          }) +
          activity("S1", { SuspendDate: "2027-03-02T16:00:00" }) +
          activity("S2", { ResumeDate: "2027-03-09T08:00:00" }),
      }),
    );
    assert.deepEqual(result.activities.get("E1"), {
      objectId: "4242",
      limitations: [],
      stored: { earlyStart: "2027-03-01T08:00", earlyFinish: "2027-03-01T16:00", lateStart: "2027-03-08T08:00", lateFinish: "2027-03-08T16:00" },
      durations: { remaining: 480, atCompletion: 480 },
    });
    assert.deepEqual(result.activities.get("S1")?.limitations, ["suspend-resume"]);
    assert.deepEqual(result.activities.get("S2")?.limitations, ["suspend-resume"]);
  });

  test("P6's Remaining and At Completion, in work minutes; one that's missing or isn't a duration is left out", () => {
    const durationsOf = (fields: Fields) => read(p6({ inside: wbs("100", "SITE", "Sitework") + activity("A1", fields) })).activities.get("A1")?.durations;
    const started = { Status: "In Progress", ActualStartDate: "2027-02-26T08:00:00" };
    assert.deepEqual(durationsOf({ ...started, RemainingDuration: "12.5", AtCompletionDuration: "20.0" }), { remaining: 750, atCompletion: 1200 });
    assert.deepEqual(durationsOf({ RemainingDuration: "8.0", AtCompletionDuration: undefined }), { remaining: 480 });
    assert.deepEqual(durationsOf({ ...started, RemainingDuration: "8.125", AtCompletionDuration: "8.125" }), { remaining: 487.5, atCompletion: 487.5 }, "not rounded");
    for (const broken of [undefined, "", "banana", "-8.0", "Infinity"]) {
      assert.deepEqual(durationsOf({ RemainingDuration: broken, AtCompletionDuration: "0.0" }), { atCompletion: 0 }, broken);
      assert.deepEqual(durationsOf({ RemainingDuration: "8.0", AtCompletionDuration: broken }), { remaining: 480 }, broken);
    }
  });

  test("a milestone keeps only the stored dates P6 wrote", () => {
    const result = read(
      p6({
        inside:
          wbs("100", "SITE", "Sitework") +
          activity("M1", { Type: "Finish Milestone", PlannedDuration: "0.0", EarlyFinishDate: "2027-03-05T16:00:00", LateFinishDate: "2027-03-05T16:00:00" }),
      }),
    );
    assert.deepEqual(result.activities.get("M1")?.stored, { earlyFinish: "2027-03-05T16:00", lateFinish: "2027-03-05T16:00" });
  });

  test("an open activity with no early or late date keeps its remaining ones; one with any of them, a complete one, or one P6 never calculated doesn't", () => {
    const remainingEarly = { RemainingEarlyStartDate: "2027-03-01T08:00:00", RemainingEarlyFinishDate: "2027-03-01T16:00:00" };
    const remainingLateStart = { RemainingLateStartDate: "2027-03-08T08:00:00" };
    const remainingLateFinish = { RemainingLateFinishDate: "2027-03-08T16:00:00" };
    const remaining = { ...remainingEarly, ...remainingLateStart, ...remainingLateFinish };
    const result = read(
      p6({
        inside:
          wbs("100", "SITE", "Sitework") +
          activity("R1", remaining) +
          activity("R2", { ...remaining, Status: "In Progress", ActualStartDate: "2027-02-26T08:00:00", RemainingDuration: "8.0" }) +
          activity("R3", { ...remainingEarly, ...remainingLateStart }) +
          activity("R4", { ...remainingEarly, ...remainingLateFinish }) +
          activity("L1", { ...remaining, LateStartDate: "2027-03-09T08:00:00", LateFinishDate: "2027-03-09T16:00:00" }) +
          activity("C1", { ...remaining, Status: "Completed", ActualStartDate: "2027-02-25T08:00:00", ActualFinishDate: "2027-02-25T16:00:00" }) +
          activity("N1", remainingEarly),
      }),
    );
    const early = { earlyStart: "2027-03-01T08:00", earlyFinish: "2027-03-01T16:00" };
    const fromRemaining = { ...early, lateStart: "2027-03-08T08:00", lateFinish: "2027-03-08T16:00" };
    assert.deepEqual(result.activities.get("R1")?.stored, fromRemaining);
    assert.deepEqual(result.activities.get("R2")?.stored, fromRemaining);
    assert.deepEqual(result.activities.get("R3")?.stored, { ...early, lateStart: "2027-03-08T08:00" });
    assert.deepEqual(result.activities.get("R4")?.stored, { ...early, lateFinish: "2027-03-08T16:00" });
    assert.deepEqual(result.activities.get("L1")?.stored, { lateStart: "2027-03-09T08:00", lateFinish: "2027-03-09T16:00" });
    assert.deepEqual(result.activities.get("C1")?.stored, {});
    assert.deepEqual(result.activities.get("N1")?.stored, {});
  });
});

describe("the ScheduleOptions block", () => {
  const block = (fields: Fields) => element("ScheduleOptions", { ...fields, ProjectObjectId: "888" });
  const site = `${wbs("100", "SITE", "Sitework")}${activity("A1")}`;

  test("an option written only in the block is read from there", () => {
    const { project } = scheduleOf(p6({ project: { OutOfSequenceScheduleType: undefined }, inside: `${block({ OutOfSequenceScheduleType: "Retained Logic" })}${site}` }));
    assert.equal(project.options.outOfSequence, "retained-logic");
  });

  test("when the block and the project disagree, the block wins", () => {
    const { project } = scheduleOf(
      p6({ project: { CriticalActivityPathType: "Critical Float" }, inside: `${block({ CriticalActivityPathType: "Longest Path" })}${site}` }),
    );
    assert.deepEqual(project.options.critical, { kind: "longest-path" });
  });

  test("the block's other fields are reported, never read", () => {
    const { notRead } = read(p6({ inside: `${block({ LevelAllResources: "0", OutOfSequenceScheduleType: "Progress Override" })}${site}` }));
    assert.equal(notRead["Project/ScheduleOptions/LevelAllResources"], 1);
    assert.equal(notRead["Project/ScheduleOptions/ProjectObjectId"], 1);
    assert.equal(notRead["Project/ScheduleOptions/OutOfSequenceScheduleType"], undefined);
  });
});

describe("calendars and codes inside the project", () => {
  test("a file whose only calendars are inside the project loads, and its activities get them", () => {
    const schedule = scheduleOf(
      p6({
        calendars: "",
        project: { ActivityDefaultCalendarObjectId: "8" },
        inside: `${calendar("8", "Project five day")}${calendar("9", "Project six day")}${wbs("100", "SITE", "Sitework")}${activity("A1", { CalendarObjectId: "8" })}${activity("A2", { CalendarObjectId: "9" })}`,
      }),
    );
    assert.deepEqual(
      schedule.calendars.map((c) => c.id),
      ["project-five-day", "project-six-day"],
    );
    assert.equal(activityOf(schedule, "A1").calendar, "project-five-day");
    assert.equal(activityOf(schedule, "A2").calendar, "project-six-day");
  });

  test("a top-level and a project calendar both named Standard become standard and standard-2, in that order", () => {
    const schedule = scheduleOf(
      p6({
        calendars: calendar("5", "Standard"),
        inside: `${calendar("8", "Standard")}${wbs("100", "SITE", "Sitework")}${activity("A1")}${activity("A2", { CalendarObjectId: "8" })}`,
      }),
    );
    assert.deepEqual(
      schedule.calendars.map((c) => c.id),
      ["standard", "standard-2"],
    );
    assert.equal(activityOf(schedule, "A2").calendar, "standard-2");
  });

  const withCode = (id: string, typeObjectId: string, valueObjectId: string) =>
    activity(id).replace("</Activity>", `<Code><TypeObjectId>${typeObjectId}</TypeObjectId><ValueObjectId>${valueObjectId}</ValueObjectId></Code></Activity>`);

  test("code types and values inside the project load with the activities' codes", () => {
    const projectCodes =
      element("ActivityCodeType", { Name: "Area", ObjectId: "82", ProjectObjectId: "888", Scope: "Project" }) +
      element("ActivityCode", { CodeTypeObjectId: "82", CodeValue: "North Lot", ObjectId: "820", ProjectObjectId: "888" });
    const codes = element("ActivityCodeType", { Name: "Phase", ObjectId: "71", Scope: "Global" }) + element("ActivityCode", { CodeTypeObjectId: "71", CodeValue: "Site", ObjectId: "710" });
    const schedule = scheduleOf(p6({ codes, inside: `${projectCodes}${wbs("100", "SITE", "Sitework")}${withCode("A1", "82", "820")}${withCode("A2", "71", "710")}` }));
    assert.deepEqual(activityOf(schedule, "A1").codes, [{ type: "Area", value: "North Lot" }]);
    assert.deepEqual(activityOf(schedule, "A2").codes, [{ type: "Phase", value: "Site" }]);
  });

  test("two code types with the same name give C0514, also when their scopes differ", () => {
    const global = element("ActivityCodeType", { Name: "TRADES", ObjectId: "71", Scope: "Global" });
    const inside = `${element("ActivityCodeType", { Name: "TRADES", ObjectId: "81", ProjectObjectId: "888", Scope: "Project" })}${wbs("100", "SITE", "Sitework")}${activity("A1")}`;
    assert.deepEqual(importP6Xml(p6({ codes: global, inside })).diagnostics.map((d) => [d.code, d.where]), [["C0514", { path: "Project.ActivityCodeType[0].Name" }]]);
    assert.deepEqual(codesOf(p6({ codes: global + global.replace("71", "72") })), ["C0514"]);
  });

  test("code types inside a BaselineProject aren't read", () => {
    const codes = `${element("ActivityCodeType", { Name: "TRADES", ObjectId: "71", Scope: "Global" })}<BaselineProject>${element("ActivityCodeType", { Name: "TRADES", ObjectId: "91", Scope: "Project" })}</BaselineProject>`;
    assert.ok(read(p6({ codes })));
  });
});

describe("codes", () => {
  test("activity codes read their type's name and their value", () => {
    const codes =
      element("ActivityCodeType", { Name: "Phase", ObjectId: "71", Scope: "Global" }) +
      element("ActivityCodeType", { Name: "Area", ObjectId: "72", Scope: "Global" }) +
      element("ActivityCode", { CodeTypeObjectId: "71", CodeValue: "Site", Description: "Sitework phase", ObjectId: "710" }) +
      element("ActivityCode", { CodeTypeObjectId: "72", CodeValue: "North Lot", Description: "North", ObjectId: "720" });
    const schedule = scheduleOf(
      p6({
        codes,
        inside: `${wbs("100", "SITE", "Sitework")}${activity("A1", {}).replace(
          "</Activity>",
          "<Code><TypeObjectId>71</TypeObjectId><ValueObjectId>710</ValueObjectId></Code><Code><TypeObjectId>72</TypeObjectId><ValueObjectId>720</ValueObjectId></Code></Activity>",
        )}`,
      }),
    );
    assert.deepEqual(activityOf(schedule, "A1").codes, [
      { type: "Phase", value: "Site" },
      { type: "Area", value: "North Lot" },
    ]);
    roundTrips(schedule);
  });

  test("a code type or value with no ObjectId stops the load, even when an activity code is missing its link too", () => {
    const cases = [
      {
        codes: element("ActivityCodeType", { Name: "Phase", Scope: "Global" }) + element("ActivityCode", { CodeTypeObjectId: "71", CodeValue: "Site", ObjectId: "710" }),
        code: "<Code><ValueObjectId>710</ValueObjectId></Code>",
        place: "ActivityCodeType[0].ObjectId",
        message: 'Activity code "Phase": it has no ObjectId. Export the project from P6 again.',
      },
      {
        codes: element("ActivityCodeType", { Name: "Phase", ObjectId: "71", Scope: "Global" }) + element("ActivityCode", { CodeTypeObjectId: "71", CodeValue: "Site" }),
        code: "<Code><TypeObjectId>71</TypeObjectId></Code>",
        place: "ActivityCode[0].ObjectId",
        message: 'Activity code "Phase", value "Site": it has no ObjectId. Export the project from P6 again.',
      },
    ];
    for (const { codes, code, place, message } of cases) {
      const inside = `${wbs("100", "SITE", "Sitework")}${activity("A1").replace("</Activity>", `${code}</Activity>`)}`;
      assert.deepEqual(importP6Xml(p6({ codes, inside })), refusedWith(message, place));
    }
  });
});

describe("criterion 15: the code dictionary", () => {
  const codeType = (fields: Fields) => element("ActivityCodeType", { Name: "Area", ObjectId: "71", Scope: "Global", ...fields });
  const codeValue = (fields: Fields) => element("ActivityCode", { CodeTypeObjectId: "71", CodeValue: "N", ObjectId: "710", ...fields });
  const codesFrom = (codes: string, inside?: string) => scheduleOf(p6({ codes, ...(inside === undefined ? {} : { inside: `${inside}${wbs("100", "SITE", "Sitework")}${activity("A1")}` }) })).codes;
  const strip = <T extends { source?: unknown }>({ source: _source, ...rest }: T) => rest;

  test("every field: scope, max length, secure flag and sort order on the type; description, sort order and color on each value", () => {
    const codes = codesFrom(
      codeType({ IsSecureCode: "1", Length: "4", SequenceNumber: "2" }) +
        codeValue({ Color: "#9999ff", Description: "North Lot", SequenceNumber: "20" }) +
        codeValue({ CodeValue: "S", Color: "", ObjectId: "711", SequenceNumber: "10" }),
    );
    assert.deepEqual(codes.map(strip), [
      {
        name: "Area",
        scope: "global",
        maxLength: 4,
        secure: true,
        sortOrder: 2,
        values: [
          { value: "N", description: "North Lot", sortOrder: 20, color: "9999ff" },
          { value: "S", description: "", sortOrder: 10 },
        ],
      },
    ]);
  });

  test("a code type with no Length, IsSecureCode or SequenceNumber takes the defaults, and values nobody uses are kept", () => {
    assert.deepEqual(codesFrom(element("ActivityCodeType", { Name: "Area", ObjectId: "71" }) + codeValue({})).map(strip), [
      { name: "Area", scope: "project", secure: false, values: [{ value: "N", description: "" }] },
    ]);
  });

  test("a Project-scope code type inside the project loads as project, and EPS as eps", () => {
    const inside = element("ActivityCodeType", { Name: "Zone", ObjectId: "81", ProjectObjectId: "888", Scope: "Project" });
    assert.deepEqual(
      codesFrom(codeType({ Scope: "EPS" }), inside).map(({ name, scope }) => [name, scope]),
      [
        ["Area", "eps"],
        ["Zone", "project"],
      ],
    );
  });

  test("a value longer than its type's Length gives C0513", () => {
    assert.deepEqual(codesOf(p6({ codes: codeType({ Length: "2" }) + codeValue({ CodeValue: "ABC" }) })), ["C0513"]);
  });

  test("a value under another value stops the load, naming CPM-65", () => {
    assert.deepEqual(
      importP6Xml(p6({ codes: codeType({}) + codeValue({ ParentObjectId: "700" }) })),
      refusedWith('Activity code "Area", value "N": it sits under another value, which isn\'t in OpenCPM yet (CPM-65)', "ActivityCode[0].ParentObjectId"),
    );
  });

  test("a value whose code type isn't in the file stops the load", () => {
    assert.deepEqual(
      importP6Xml(p6({ codes: codeType({}) + codeValue({ CodeTypeObjectId: "99" }) })),
      refusedWith('Activity code value "N": its activity code isn\'t in this file (ObjectId 99). Export the project from P6 again.', "ActivityCode[0].CodeTypeObjectId"),
    );
  });

  test("a scope or secure flag P6 doesn't write is refused by name", () => {
    assert.deepEqual(importP6Xml(p6({ codes: codeType({ Scope: "Company" }) })), refusedWith('Activity code "Area": OpenCPM doesn\'t know the scope "Company"', "ActivityCodeType[0].Scope"));
    assert.deepEqual(importP6Xml(p6({ codes: codeType({ IsSecureCode: "2" }) })), refusedWith('Activity code "Area": OpenCPM doesn\'t know the setting "2" for "Secure Code"', "ActivityCodeType[0].IsSecureCode"));
  });

  test("none of the dictionary's fields is left in the not-read report", () => {
    const { notRead } = read(p6({ codes: codeType({ IsSecureCode: "0", Length: "4", SequenceNumber: "1" }) + codeValue({ Color: "#000000", Description: "x", SequenceNumber: "1" }) }));
    assert.deepEqual(Object.keys(notRead).filter((path) => path.includes("ActivityCode")), []);
  });
});

describe("fields", () => {
  test("every element not read is reported by path, outermost only, with its count", () => {
    const { notRead } = read(p6({ inside: `${wbs("100", "SITE", "Sitework")}${activity("A1")}${activity("A2")}` }));
    assert.deepEqual(notRead, {
      "Calendar/HoursPerMonth": 1,
      "Calendar/IsDefault": 1,
      Currency: 1,
      "Project/CalculateFloatBasedOnFinishDate": 1,
      "Project/ObjectId": 1,
      "Project/Activity/ActualDuration": 2,
      "Project/Activity/DurationType": 2,
      "Project/WBS/ProjectObjectId": 1,
      ProjectList: 1,
    });
    for (const path of Object.keys(notRead)) assert.equal(isKept(path), false, path);
  });
});

describe("a character written as a number code", () => {
  const named = (written: string, doctype = "") =>
    p6({ inside: activity("A1", { Name: written, WBSObjectId: undefined }) }).replace("<APIBusinessObjects", () => `${doctype}<APIBusinessObjects`);
  const nameFrom = (written: string, doctype?: string) => activityOf(scheduleOf(named(written, doctype)), "A1").name;

  for (const [written, name] of [
    ["Caf&#233;", "Café"],
    ["Caf&#xE9;", "Café"],
    ["Caf&#xe9;", "Café"],
    ["&#x1F3D7; Crane", "🏗 Crane"],
    ["Pour&#xD;Slab", "Pour\rSlab"],
    ["Pour&#13;&#10;Slab", "Pour\r\nSlab"],
    ["Pour&#9;Slab", "Pour\tSlab"],
    ["&#60;Slab&#62; &#38;amp;", "<Slab> &amp;"],
  ] as const) {
    test(`${written} comes in as the character`, () => {
      assert.equal(nameFrom(written), name);
    });
  }

  test("a code a name spells out, in an escaped ampersand or a CDATA, stays as written", () => {
    assert.equal(nameFrom("Caf&amp;#233;"), "Caf&#233;");
    assert.equal(nameFrom("<![CDATA[Caf&#233;]]>"), "Caf&#233;");
    assert.equal(nameFrom("&amp;copy;"), "&copy;");
  });

  for (const code of ["&#1;", "&#x1;", "&#0;", "&#0031;", "&#x1F;", "&#55356;", "&#xDFD7;", "&#65534;", "&#xFFFE;", "&#xffff;", "&#1114112;", "&#x110000;"]) {
    test(`${code}, a character XML doesn't allow, stops the import by its code`, () => {
      const refused = refusedWith(`This P6 XML file holds ${code}, a number code for a character XML doesn't allow. Remove it from the file, or export the file from P6 again.`);
      assert.deepEqual(importP6Xml(named(`Caf&#233; <![CDATA[&#2;]]><!-- &#3; -->Pour${code}Slab`)), refused);
      assert.deepEqual(importP6Xml(p6({ inside: activity("A1").replace("<Activity>", `<Activity a="${code}">`) })), refused);
    });
  }

  test("a code for a character XML doesn't allow is plain text in an escaped ampersand, a CDATA, a comment or an instruction", () => {
    assert.equal(nameFrom("Pour&amp;#1;Slab"), "Pour&#1;Slab");
    assert.equal(nameFrom("Pour<![CDATA[&#1;]]>Slab"), "Pour&#1;Slab");
    assert.equal(nameFrom("Pour<!-- &#1; -->Slab"), "PourSlab");
    assert.equal(nameFrom("Pour<?a &#1;?>Slab"), "PourSlab");
  });

  test("the first and last characters XML allows on each side of the ones it doesn't come in", () => {
    assert.equal(nameFrom("a&#x20;&#xD7FF;&#xE000;&#xFFFD;&#x10000;&#x10FFFF;"), "a \uD7FF\uE000\uFFFD\u{10000}\u{10FFFF}");
  });

  test("a name the file's DOCTYPE defines reads as the DOCTYPE says", () => {
    assert.equal(nameFrom("&copy; Slab", '<!DOCTYPE APIBusinessObjects [<!ENTITY copy "Copy of">]>'), "Copy of Slab");
  });

  test("a WBS code, a code value and its description read them too", () => {
    const codes =
      element("ActivityCodeType", { Name: "Phas&#233;", ObjectId: "71" }) +
      element("ActivityCode", { CodeTypeObjectId: "71", CodeValue: "Sit&#233;", Description: "Sit&#xE9;work", ObjectId: "710" });
    const schedule = scheduleOf(p6({ project: { Name: "Clinic&#xD;" }, calendars: calendar("5", "&#233;"), codes, inside: wbs("100", "S&#233;", "S&#233;") }));
    assert.equal(schedule.project.name, "Clinic\r");
    assert.equal(schedule.calendars[0]?.name, "é");
    assert.deepEqual(schedule.codes.map(({ name, values }) => ({ name, values })), [{ name: "Phasé", values: [{ value: "Sité", description: "Sitéwork" }] }]);
    assert.deepEqual(schedule.wbs.map(({ path, name }) => [path, name]), [[["Sé"], "Sé"]]);
  });
});

describe("spaces at either end", () => {
  test("a name, WBS code, code value or description keeps them, in CDATA too", () => {
    const codes =
      element("ActivityCodeType", { Name: " Phase ", ObjectId: "71" }) +
      element("ActivityCode", { CodeTypeObjectId: "71", CodeValue: " Site ", Description: " Sitework phase ", ObjectId: "710" });
    const { schedule, resourceCalendars } = read(
      p6({
        project: { Name: " Clinic " },
        calendars: calendar("5", " Five Day ") + calendar("6", " Crane ", { type: "Resource" }),
        codes,
        inside:
          wbs("100", " SITE ", " Sitework ") +
          activity("A1", { Name: "<![CDATA[ Pour footings ]]>" }).replace("</Activity>", "<Code><TypeObjectId>71</TypeObjectId><ValueObjectId>710</ValueObjectId></Code></Activity>") +
          activity("A2", { Name: " " }),
      }),
    );
    assert.equal(schedule.project.name, " Clinic ");
    assert.deepEqual(schedule.calendars.map(({ id, name }) => [id, name]), [["five-day", " Five Day "]]);
    assert.deepEqual(resourceCalendars, [" Crane "]);
    assert.deepEqual(schedule.codes.map(({ name, values }) => ({ name, values })), [{ name: " Phase ", values: [{ value: " Site ", description: " Sitework phase " }] }]);
    assert.deepEqual(schedule.wbs, [{ path: [" SITE "], name: " Sitework ", sortOrder: 1 }]);
    const footings = activityOf(schedule, "A1");
    assert.equal(footings.name, " Pour footings ");
    assert.deepEqual(footings.wbs, [" SITE "]);
    assert.deepEqual(footings.codes, [{ type: " Phase ", value: " Site " }]);
    assert.equal(activityOf(schedule, "A2").name, " ");
    roundTrips(schedule);
  });

  test("WBS siblings and code values that differ only by a space stay apart", () => {
    const codes =
      element("ActivityCodeType", { Name: "Phase", ObjectId: "71" }) +
      element("ActivityCode", { CodeTypeObjectId: "71", CodeValue: "Site", ObjectId: "710" }) +
      element("ActivityCode", { CodeTypeObjectId: "71", CodeValue: "Site ", ObjectId: "711" });
    const schedule = scheduleOf(p6({ codes, inside: wbs("100", "SITE", "One") + wbs("101", "SITE ", "Two") + activity("A1", { WBSObjectId: "101" }) }));
    assert.deepEqual(schedule.wbs.map(({ path }) => path), [["SITE"], ["SITE "]]);
    assert.deepEqual(activityOf(schedule, "A1").wbs, ["SITE "]);
    assert.deepEqual(schedule.codes[0]?.values.map(({ value }) => value), ["Site", "Site "]);
  });

  test("an ID, date, number, ObjectId or P6 word loses them", () => {
    const spaced = p6({
      project: { Id: " 7001 ", DataDate: " 2027-03-01T00:00:00 " },
      inside: wbs(" 100 ", "SITE", "Sitework") + activity(" A1 ", { PlannedDuration: " 16.0 ", Type: " Task Dependent " }),
    });
    const plain = p6({ inside: wbs("100", "SITE", "Sitework") + activity("A1", { Name: "Activity  A1 ", PlannedDuration: "16.0" }) });
    assert.deepEqual(scheduleOf(spaced), scheduleOf(plain));
  });

  test("the line breaks and indents between elements are not text", () => {
    assert.deepEqual(parseXml("<WBS>\n  <Name> Sitework </Name>\n</WBS>"), { name: "WBS", text: "", children: [{ name: "Name", text: " Sitework ", children: [] }] });
  });
});

describe("a file that isn't whole", () => {
  const INCOMPLETE = "This P6 XML file is incomplete or damaged. Export it from P6 again.";
  const outcomeOf = (xml: string) => {
    const result = importP6Xml(xml);
    if (result.read) return "imported";
    return isDeepStrictEqual(result, refusedWith(INCOMPLETE)) ? INCOMPLETE : JSON.stringify(result);
  };
  const whole = () => {
    const first = nextObjectId;
    return p6({ inside: wbs("100", "SITE", "Sitework") + activity("A1") + activity("A2") + relationship(first, first + 1, "Finish to Start") });
  };

  test("is refused wherever it was cut off", () => {
    const xml = whole();
    assert.equal(outcomeOf(xml), "imported");
    const outcomes = new Set(Array.from({ length: xml.length }, (_, length) => outcomeOf(xml.slice(0, length))));
    assert.deepEqual([...outcomes], [INCOMPLETE]);
  });

  test("is refused when a piece missing from the middle leaves a tag open", () => {
    const xml = whole();
    const afterFirstObjectId = xml.indexOf("</ObjectId>", xml.indexOf("<Activity>"));
    const endOfLastActivity = xml.lastIndexOf("</Activity>");
    assert.equal(outcomeOf(xml.slice(0, afterFirstObjectId) + xml.slice(endOfLastActivity)), INCOMPLETE);
  });
});

describe("markup that isn't an element", () => {
  const CLINIC = readFileSync(join(import.meta.dirname, "clinic-from-p6.xml"), "utf8");
  const DECLARATION_END = CLINIC.indexOf("?>") + "?>".length;
  const FIRST_ACTIVITY_END = CLINIC.indexOf("</Activity>") + "</Activity>".length;
  const PROJECT_END = CLINIC.lastIndexOf("</Project>");
  const INSIDE_A_NAME = CLINIC.indexOf("<Name>", FIRST_ACTIVITY_END) + "<Name>Fo".length;
  const putAt = (at: number, markup: string) => CLINIC.slice(0, at) + markup + CLINIC.slice(at);
  const aroundTheOtherActivities = (open: string, close: string) =>
    CLINIC.slice(0, FIRST_ACTIVITY_END) + open + CLINIC.slice(FIRST_ACTIVITY_END, PROJECT_END) + close + CLINIC.slice(PROJECT_END);
  const withAttributes = (first: string, last: string) => {
    const at = CLINIC.lastIndexOf("<Activity>");
    return `${CLINIC.slice(0, at).replace("<Activity>", `<Activity a="${first}">`)}<Activity a="${last}">${CLINIC.slice(at + "<Activity>".length)}`;
  };

  const damaged = {
    "<!foo>": putAt(FIRST_ACTIVITY_END, "<!foo>"),
    "<!foo/>": putAt(FIRST_ACTIVITY_END, "<!foo/>"),
    "<!>": putAt(FIRST_ACTIVITY_END, "<!>"),
    "an <!ENTITY> outside a DOCTYPE": putAt(FIRST_ACTIVITY_END, "<!ENTITY a 'b'>"),
    "a <!foo> inside a name": putAt(INSIDE_A_NAME, "<!foo>"),
    "a <! before the root": putAt(DECLARATION_END, "<! "),
    "a CDATA opening that lost its letters": aroundTheOtherActivities("<![x>", "<![CDATA[]]>"),
    "a CDATA opening in lower case": aroundTheOtherActivities("<![cdata[", "]]>"),
    "a DOCTYPE inside the project": putAt(FIRST_ACTIVITY_END, "<!DOCTYPE a>"),
    "a DOCTYPE inside the project with an open quote": aroundTheOtherActivities("<!DOCTYPE a '>", "'>"),
    "a <?>": putAt(FIRST_ACTIVITY_END, "<?>"),
    "a <?> with a processing instruction later": aroundTheOtherActivities("<?>", "<?a?>"),
    "a <!foo> between attributes holding comment marks": withAttributes("<!--", "-->").replace("</Activity>", "</Activity><!foo>"),
    "a <!foo> after a DOCTYPE whose bracket never closes": putAt(DECLARATION_END, "<!DOCTYPE a [>").replace("</Activity>", "</Activity><!foo>").replace("Footings<", "Footings]><"),
    "a <!foo> after a DOCTYPE holding a comment mark": `${putAt(DECLARATION_END, '<!DOCTYPE a [<!ENTITY b "><!--">]>').replace("</Activity>", "</Activity><!foo>")}<!-- c -->`,
  };
  for (const [what, xml] of Object.entries(damaged)) {
    test(`${what} is refused`, () => {
      assert.deepEqual(importP6Xml(xml), refusedWith("This P6 XML file is incomplete or damaged. Export it from P6 again."));
    });
  }

  const valid = {
    "a comment between activities": putAt(FIRST_ACTIVITY_END, "<!-- it's > <!foo> <?a -->"),
    "a comment inside a name": putAt(INSIDE_A_NAME, "<!-- a -->"),
    "a CDATA between activities": putAt(FIRST_ACTIVITY_END, "<![CDATA[<!foo> <!-- <?a]]>"),
    "a CDATA inside a name": putAt(INSIDE_A_NAME, "<![CDATA[]]>"),
    "a processing instruction between activities": putAt(FIRST_ACTIVITY_END, "<?a <!foo> <!-- ?>"),
    "a processing instruction inside a name": putAt(INSIDE_A_NAME, "<?a b?>"),
    "a processing instruction with an apostrophe": putAt(FIRST_ACTIVITY_END, "<?a it's?>"),
    "two processing instructions with an apostrophe": aroundTheOtherActivities("<?a it's?>", "<?a it's?>"),
    "a DOCTYPE before the root": putAt(DECLARATION_END, "<!DOCTYPE APIBusinessObjects SYSTEM 'p6.dtd'>"),
    "a DOCTYPE with declarations, after a comment": putAt(DECLARATION_END, '<!-- a -->\n<!DOCTYPE APIBusinessObjects [<!ENTITY a "<b>c</b>"> <!ENTITY d "e">]>'),
    "a DOCTYPE with a bracket in its address": putAt(DECLARATION_END, '<!DOCTYPE APIBusinessObjects SYSTEM "http://[::1]/p6.dtd">'),
    "a DOCTYPE with its own ending inside a quote": putAt(DECLARATION_END, '<!DOCTYPE APIBusinessObjects [<!ENTITY a "<b]>"> <!ENTITY c "d">]>'),
    "a DOCTYPE with half an instruction inside a quote": putAt(DECLARATION_END, '<!DOCTYPE APIBusinessObjects [<!ENTITY a "><?b">]>').replace("</Activity>", "</Activity><?c d?>"),
    "attributes holding the two halves of an instruction": withAttributes("<?b", "?>"),
    "a comment and a processing instruction after the root": `${CLINIC}<!-- a --><?a it's?>`,
  };
  for (const [what, xml] of Object.entries(valid)) {
    test(`${what} changes nothing`, () => {
      assert.deepEqual(read(xml), read(CLINIC));
    });
  }

  test("no character after <! or <? hides an activity", () => {
    const clean = read(CLINIC);
    const outcomeOf = (xml: string) => {
      const result = importP6Xml(xml);
      if (isDeepStrictEqual(result.read, clean)) return "identical";
      const [diagnostic] = result.diagnostics;
      return diagnostic && isDeepStrictEqual(result, refusedWith(diagnostic.message)) ? "refused" : "changed";
    };
    const printable = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
    const ends = [">", "/>", "?>", "]]>", "'>"];
    const changed = ["<!", "<?"].flatMap((start) =>
      printable.flatMap((next) =>
        ends.flatMap((end) => {
          const markup = `${start}${next}${end}`;
          return [putAt(FIRST_ACTIVITY_END, markup), putAt(INSIDE_A_NAME, markup)].some((xml) => outcomeOf(xml) === "changed") ? [markup] : [];
        }),
      ),
    );
    assert.deepEqual(changed, []);
  });

  test("a CDATA keeps text that looks like markup", () => {
    const xml = putAt(INSIDE_A_NAME, "<![CDATA[<?a?><!-- b --><!foo>]]>");
    assert.equal(read(xml).schedule.activities[1]?.name, "Fo<?a?><!-- b --><!foo>rm and Pour Footings");
  });
});

describe("ObjectIds", () => {
  const renumbered = (xml: string) => {
    const fresh = new Map<string, string>();
    return xml.replace(/<(\w*ObjectId)>(\d+)<\/\1>/g, (_, name: string, id: string) => {
      if (!fresh.has(id)) fresh.set(id, String(7_000_000 - fresh.size * 13));
      return `<${name}>${fresh.get(id)}</${name}>`;
    });
  };

  test("a re-export with every ObjectId renumbered reads to the same schedule", () => {
    const first = nextObjectId;
    const codes =
      element("ActivityCodeType", { Name: "Phase", ObjectId: "71", Scope: "Global" }) +
      element("ActivityCode", { CodeTypeObjectId: "71", CodeValue: "Site", ObjectId: "710" });
    const xml = p6({
      codes,
      calendars: calendar("5", "Standard") + calendar("6", "Six day"),
      project: { ActivityDefaultCalendarObjectId: "6" },
      inside:
        wbs("100", "BLDG", "Building") +
        wbs("101", "FDN", "Foundations", "100") +
        wbs("102", undefined, "No code", "100") +
        activity("A1", { WBSObjectId: "101", EarlyStartDate: "2027-03-01T08:00:00" }).replace(
          "</Activity>",
          "<Code><TypeObjectId>71</TypeObjectId><ValueObjectId>710</ValueObjectId></Code></Activity>",
        ) +
        activity("A2", { WBSObjectId: "102", CalendarObjectId: "6", Type: "Resource Dependent" }) +
        activity("A3", { WBSObjectId: "99" }) +
        relationship(first, first + 1, "Finish to Start", "8.0") +
        relationship(first + 1, first + 2, "Start to Start"),
    });
    const again = renumbered(xml);
    assert.notEqual(again, xml);

    const before = read(xml);
    const after = read(again);
    assert.deepEqual(after.schedule, before.schedule);
    assert.deepEqual(after.notRead, before.notRead);
    for (const [id, record] of before.activities) {
      const other = after.activities.get(id);
      assert.ok(other, id);
      assert.notEqual(other.objectId, record.objectId);
      assert.deepEqual({ ...other, objectId: record.objectId }, record);
    }
  });
});

test("a P6 file with a logic loop imports, and calculate and the written text report the loop", () => {
  const first = nextObjectId;
  const schedule = scheduleOf(
    p6({
      inside:
        wbs("100", "SITE", "Sitework") +
        activity("A1") +
        activity("A2") +
        relationship(first, first + 1, "Finish to Start") +
        relationship(first + 1, first, "Finish to Start"),
    }),
  );
  assert.deepEqual(calculate(schedule).diagnostics.map((d) => d.code), ["C0604"]);
  assert.deepEqual(parseProject(writeProject(schedule)).diagnostics.map((d) => d.code), ["C0604"]);
});

describe("a file the import refuses", () => {
  for (const { what, text, place, message } of BAD_FILES) {
    test(`${what} returns only C0802, saying why`, () => {
      assert.deepEqual(importP6Xml(text), refusedWith(message, place));
    });
  }
});
