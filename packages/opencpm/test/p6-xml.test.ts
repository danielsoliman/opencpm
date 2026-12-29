import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { after, describe, test } from "node:test";
import { importP6Xml } from "@opencpm/p6-xml";
import { BAD_FILES } from "../../p6-xml/test/badFiles.ts";

const MAIN = join(import.meta.dirname, "../src/index.ts");
const P05 = join(import.meta.dirname, "../../p6-xml/fixtures/p05.xml.gz");
const CLINIC = join(import.meta.dirname, "../../../examples/clinic");

const opencpm = (...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [MAIN, ...args], { encoding: "utf8", maxBuffer: Infinity });
  return { status, stdout, stderr };
};

const scratch = join(import.meta.dirname, "../../../.scratch/cli-p6-xml-test");
rmSync(scratch, { recursive: true, force: true });
mkdirSync(scratch, { recursive: true });
after(() => rmSync(scratch, { recursive: true, force: true }));

function scratchFile(name: string, text: string): string {
  const path = join(scratch, name);
  writeFileSync(path, text);
  return path;
}

const el = (name: string, inner = "") => `<${name}>${inner}</${name}>`;
const fields = (record: Record<string, string>) => Object.entries(record).map(([name, value]) => el(name, value)).join("");

function activity(n: number, extra: Record<string, string> = {}) {
  return el(
    "Activity",
    fields({
      CalendarObjectId: "5",
      Id: `A${n}`,
      Name: `Activity ${n}`,
      ObjectId: String(1000 + n),
      PlannedDuration: "8.0",
      RemainingDuration: "8.0",
      Status: "Not Started",
      Type: "Task Dependent",
      WBSObjectId: "100",
      ...extra,
    }),
  );
}

const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
  .map((day, i) => el("StandardWorkHours", el("DayOfWeek", day) + (i < 5 ? el("WorkTime", el("Start", "08:00:00") + el("Finish", "15:59:00")) : "<WorkTime/>")))
  .join("");

function p6(parts: { top?: string; calendar?: string; project?: string; activities: string }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<APIBusinessObjects>${parts.top ?? ""}${el("Calendar", fields({ HoursPerDay: "8.0", Name: "Standard", ObjectId: "5" }) + (parts.calendar ?? "") + el("StandardWorkWeek", WEEK))}${el(
    "Project",
    fields({
      ActivityDefaultCalendarObjectId: "5",
      CriticalActivityFloatLimit: "0.0",
      CriticalActivityPathType: "Critical Float",
      DataDate: "2027-03-01T00:00:00",
      Id: "CLINIC",
      Name: "Clinic Addition",
      OutOfSequenceScheduleType: "Progress Override",
      PlannedStartDate: "2027-03-01T00:00:00",
      WBSObjectId: "99",
    }) +
      (parts.project ?? "") +
      el("WBS", fields({ Code: "SITE", Name: "Sitework", ObjectId: "100", ParentObjectId: "99" })) +
      parts.activities,
  )}</APIBusinessObjects>
`;
}

const EVERYTHING = p6({
  top: el("Currency", el("Symbol", "$")) + el("Resource", el("Name", "Crew")) + el("ResourceRate", el("PricePerUnit", "1")) + el("UDFType", el("Title", "Note")) + el("Zed", "1"),
  calendar: fields({ IsDefault: "1", IsPersonal: "0", Type: "Global" }),
  project:
    fields({
      AddActualToRemaining: "0",
      AnnualDiscountRate: "0",
      Foo: "1",
      LastUpdateDate: "2027-03-01T00:00:00",
      LinkPercentCompleteWithActual: "1",
      ObjectId: "888",
      Status: "Active",
      StrategicPriority: "500",
    }) +
    el("UDF", el("TextValue", "x")) +
    el("ActivityCodeType", fields({ IsSecureCode: "0", Name: "Phase", ObjectId: "71", Scope: "Project" })) +
    el("Calendar", fields({ HoursPerDay: "8.0", HoursPerWeek: "40.0", IsDefault: "0", Name: "Project calendar", ObjectId: "6", Type: "Project" }) + el("StandardWorkWeek", WEEK)),
  activities: [
    activity(1, { Type: "Resource Dependent" }),
    activity(2, { Type: "Resource Dependent" }),
    activity(3, { ExpectedFinishDate: "2027-03-05T16:00:00" }),
    activity(4, { ExpectedFinishDate: "2027-03-05T16:00:00" }),
    activity(5, { SuspendDate: "2027-03-02T16:00:00" }),
    activity(6, { ResumeDate: "2027-03-04T08:00:00" }),
  ].join(""),
});

const ONE_OF_EACH = p6({
  project: fields({ Foo: "1", ObjectId: "888" }),
  activities: [activity(1, { Type: "Resource Dependent" }), activity(2, { ExpectedFinishDate: "2027-03-05T16:00:00" }), activity(3, { SuspendDate: "2027-03-02T16:00:00" })].join(""),
});

const ZERO_DAYS_REMAINING = "An activity here has 0 days remaining, so unfinished work looks finished. Get a new date from the field, or mark it complete.";

const resourceCalendar = (objectId: string, name: string) =>
  el("Calendar", fields({ HoursPerDay: "8.0", Name: name, ObjectId: objectId, Type: "Resource" }) + el("StandardWorkWeek", WEEK));

describe("opencpm import p6-xml", () => {
  test("a fixture becomes .cpm files that opencpm check accepts, with the warning about an expected finish the data date has passed", () => {
    const file = scratchFile("p05.xml", gunzipSync(readFileSync(P05)).toString("utf8"));
    const folder = join(scratch, "p05");
    const imported = opencpm("import", "p6-xml", file, folder);
    assert.deepEqual(imported, {
      status: 0,
      stdout: [
        "WARNING: 1 activity isn't complete, and its Expected Finish isn't after the data date, 2026-08-12 00:00",
        "  E5-PBX-101  UPS Conduit & Feeders  2026-07-23 16:00",
        ZERO_DAYS_REMAINING,
        `Wrote 158 .cpm files to ${folder}`,
        "Changed on the way in:",
        "  The Expected Finish of BD120, 2026-08-31 16:00, left out: it's As Late As Possible, so P6 ignores the date",
        "",
      ].join("\n"),
      stderr: "",
    });
    assert.equal(opencpm("check", folder).status, 0);
  });

  test("a WBS code of node_modules stops the import, and nothing is written", () => {
    const folder = join(scratch, "reserved");
    const file = scratchFile("reserved.xml", p6({ activities: "" }).replace("<Code>SITE</Code>", "<Code>node_modules</Code>"));
    assert.deepEqual(opencpm("import", "p6-xml", file, folder), {
      status: 1,
      stdout: "",
      stderr: `opencpm: ${file} can't be imported: WBS "Sitework": OpenCPM reserves the WBS code "node_modules"\n`,
    });
    assert.equal(existsSync(folder), false);
  });

  test("the report counts every group's fields, names the fields no group names, and lists each change", () => {
    const folder = join(scratch, "everything", "nested");
    const { status, stdout, stderr } = opencpm("import", "p6-xml", scratchFile("everything.xml", EVERYTHING), folder);
    assert.equal(stderr, "");
    assert.equal(status, 0);
    assert.equal(
      stdout,
      [
        `Wrote 5 .cpm files to ${folder}`,
        "Not brought in (counted in P6 fields; one activity's planned cost is one field):",
        "  Dates and durations P6 calculates, and P6's internal IDs (never read): 2 fields",
        "  Costs and units (CPM-49): 2 fields",
        "  Resources and resource assignments (CPM-50): 2 fields",
        "  User-defined fields (CPM-51): 2 fields",
        "  Percent complete and duration types (CPM-52): 2 fields",
        "  Project settings OpenCPM doesn't model (CPM-55): 2 fields",
        "  Global calendars shared across projects (CPM-72): 2 fields",
        "  Calendar details: hours per week, month and year, the personal flag, the parent calendar (CPM-80): 2 fields",
        "  Not yet tied to an issue: Project/Foo (1), Zed (1)",
        "Changed on the way in:",
        "  2 Resource Dependent activities are now Task Dependent (CPM-26)",
        "  2 activities lost their suspend and resume dates (CPM-27)",
        "",
      ].join("\n"),
    );
  });

  test("a count of one reads in the singular", () => {
    const folder = join(scratch, "one");
    assert.equal(
      opencpm("import", "p6-xml", scratchFile("one.xml", ONE_OF_EACH), folder).stdout,
      [
        `Wrote 3 .cpm files to ${folder}`,
        "Not brought in (counted in P6 fields; one activity's planned cost is one field):",
        "  Dates and durations P6 calculates, and P6's internal IDs (never read): 1 field",
        "  Not yet tied to an issue: Project/Foo (1)",
        "Changed on the way in:",
        "  1 Resource Dependent activity is now Task Dependent (CPM-26)",
        "  1 activity lost its suspend and resume dates (CPM-27)",
        "",
      ].join("\n"),
    );
  });

  const started = (ExpectedFinishDate: string, name: string) => ({ Name: name, Status: "In Progress", ActualStartDate: "2027-02-22T08:00:00", ExpectedFinishDate });
  const importReport = (name: string, xml: string) => {
    const folder = join(scratch, name);
    const { status, stdout, stderr } = opencpm("import", "p6-xml", scratchFile(`${name}.xml`, xml), folder);
    assert.deepEqual([status, stderr], [0, ""]);
    return stdout.replaceAll(folder, "<folder>").split("\n");
  };
  const optionOff = el("UseExpectedFinishDates", "0");
  const TURN_IT_ON = 'The remaining durations came in instead. To bring in the dates: turn on "Use expected finish dates" in P6, schedule the project, export, and import again.';

  test("with P6's option off, the import lists the expected finishes it left out, first", () => {
    const pipe = activity(2100, started("2027-03-12T16:00:00", "Install Underground Utilities"));
    const drain = activity(2200, { Name: "Install Storm Drain", ExpectedFinishDate: "2027-03-26T16:00:00" });
    assert.deepEqual(importReport("option-off-two", p6({ project: optionOff, activities: drain + pipe })), [
      "WARNING: P6 wasn't using Expected Finish dates, so 2 were left out",
      "  A2100  Install Underground Utilities  2027-03-12 16:00",
      "  A2200  Install Storm Drain            2027-03-26 16:00",
      TURN_IT_ON,
      "Wrote 3 .cpm files to <folder>",
      "",
    ]);
    assert.deepEqual(importReport("option-off-one", p6({ project: optionOff, activities: pipe })).slice(0, 3), [
      "WARNING: P6 wasn't using Expected Finish dates, so 1 was left out",
      "  A2100  Install Underground Utilities  2027-03-12 16:00",
      TURN_IT_ON,
    ]);
  });

  test("an expected finish left out because the activity is complete, a level of effort or As Late As Possible gets its own line", () => {
    const complete = activity(2200, { Status: "Completed", ActualStartDate: "2027-02-22T08:00:00", ActualFinishDate: "2027-02-26T16:00:00", ExpectedFinishDate: "2027-02-26T16:00:00" });
    const levelOfEffort = activity(2300, { Type: "Level of Effort", ExpectedFinishDate: "2027-03-26T16:00:00" });
    const late = activity(2500, { ...started("2027-03-26T16:00:00", "Finishes"), PrimaryConstraintType: "As Late As Possible" });
    assert.deepEqual(importReport("left-out", p6({ activities: levelOfEffort + complete + late + activity(2400, started("2027-03-26T16:00:00", "Backfill")) + activity(2600, { ExpectedFinishDate: "2027-03-26T16:00:00" }) })), [
      "Wrote 3 .cpm files to <folder>",
      "Changed on the way in:",
      "  The Expected Finish of A2200, 2027-02-26 16:00, left out: it's complete",
      "  The Expected Finish of A2300, 2027-03-26 16:00, left out: it's a level of effort",
      "  The Expected Finish of A2500, 2027-03-26 16:00, left out: it's As Late As Possible, so P6 ignores the date",
      "",
    ]);
  });

  test("a constraint left out because it's on a level of effort gets its own line, with its date when it has one", () => {
    const crane = activity(1000, { Type: "Level of Effort", PrimaryConstraintType: "Start On or After", PrimaryConstraintDate: "2027-01-11T07:00:00", SecondaryConstraintType: "Finish On or Before", SecondaryConstraintDate: "2027-06-30T16:00:00" });
    const supervision = activity(900, { Type: "Level of Effort", PrimaryConstraintType: "As Late As Possible" });
    assert.deepEqual(importReport("constraints-left-out", p6({ activities: crane + supervision })), [
      "Wrote 3 .cpm files to <folder>",
      "Changed on the way in:",
      "  The constraint on A1000, Start On or After 2027-01-11 07:00, left out: it's a level of effort",
      "  The constraint on A1000, Finish On or Before 2027-06-30 16:00, left out: it's a level of effort",
      "  The constraint on A900, As Late As Possible, left out: it's a level of effort",
      "",
    ]);
  });

  test("Resource calendars are counted last under the changes, the heading printed when theirs is the only line", () => {
    const two = p6({ top: resourceCalendar("61", "Crew 1") + resourceCalendar("62", "Crew 2"), activities: activity(1) });
    const folder = join(scratch, "resource-two");
    assert.deepEqual(opencpm("import", "p6-xml", scratchFile("resource-two.xml", two), folder), {
      status: 0,
      stdout: [`Wrote 3 .cpm files to ${folder}`, "Changed on the way in:", "  2 Resource calendars not brought in (CPM-80)", ""].join("\n"),
      stderr: "",
    });
    const one = ONE_OF_EACH.replace("<APIBusinessObjects>", `<APIBusinessObjects>${resourceCalendar("61", "Crew 1")}`);
    const oneFolder = join(scratch, "resource-one");
    assert.deepEqual(opencpm("import", "p6-xml", scratchFile("resource-one.xml", one), oneFolder).stdout.split("\n").slice(-4), [
      "  1 Resource Dependent activity is now Task Dependent (CPM-26)",
      "  1 activity lost its suspend and resume dates (CPM-27)",
      "  1 Resource calendar not brought in (CPM-80)",
      "",
    ]);
  });

  test("CPM-165: a name longer than P6 Professional holds is cut, and the report gives it in full", () => {
    const fullName = `${"Pour level 2 deck ".repeat(8)}"east"`;
    const folder = join(scratch, "long-name");
    assert.deepEqual(opencpm("import", "p6-xml", scratchFile("long-name.xml", p6({ activities: activity(1, { Name: fullName }) })), folder), {
      status: 0,
      stdout: [
        `Wrote 3 .cpm files to ${folder}`,
        "Changed on the way in:",
        `  The name of activity A1 cut from 150 to 120 characters, the most P6 Professional holds. In full: ${JSON.stringify(fullName)}`,
        "",
      ].join("\n"),
      stderr: "",
    });
    assert.equal(opencpm("check", folder).status, 0);
  });

  test("a folder that isn't empty is left as it was", () => {
    const folder = join(scratch, "full");
    mkdirSync(folder);
    writeFileSync(join(folder, "notes.txt"), "keep me");
    assert.deepEqual(opencpm("import", "p6-xml", scratchFile("full.xml", ONE_OF_EACH), folder), {
      status: 1,
      stdout: "",
      stderr: `opencpm: ${folder} isn't empty. Pick a new or empty folder.\n`,
    });
    assert.deepEqual(readdirSync(folder), ["notes.txt"]);
  });

  test("a file that doesn't exist, or that the reader refuses, gives one line and writes nothing", () => {
    const missing = join(scratch, "missing.xml");
    const folder = join(scratch, "refused");
    assert.deepEqual(opencpm("import", "p6-xml", missing, folder), { status: 1, stdout: "", stderr: `opencpm: ${missing} can't be imported: there's no such file\n` });
    const noId = scratchFile("no-id.xml", ONE_OF_EACH.replace("<Id>CLINIC</Id>", ""));
    assert.deepEqual(opencpm("import", "p6-xml", noId, folder), { status: 1, stdout: "", stderr: `opencpm: ${noId} can't be imported: Project "Clinic Addition": it has no Project ID\n` });
    assert.equal(existsSync(folder), false);
  });

  for (const [i, { what, text, message }] of BAD_FILES.entries()) {
    test(`${what} is blamed on the file, in the import's own words`, () => {
      const file = scratchFile(`bad-${i}.xml`, text);
      const folder = join(scratch, `bad-${i}`);
      assert.deepEqual(opencpm("import", "p6-xml", file, folder), { status: 1, stdout: "", stderr: `opencpm: ${file} can't be imported: ${message}\n` });
      assert.equal(existsSync(folder), false);
    });
  }

  const relationship = (type: string) => el("Relationship", fields({ Lag: "0.0", PredecessorActivityObjectId: "11020", SuccessorActivityObjectId: "11039", Type: type }));
  const badDate = el("HolidayOrExceptions", el("HolidayOrException", el("Date", "12/25/2026")));

  const DEMOS: Record<string, string> = {
    'Activity A10039: Actual Start "2027-03-01T00:00:00Z" isn\'t a date as P6 writes it': p6({ activities: activity(10039, { Status: "In Progress", ActualStartDate: "2027-03-01T00:00:00Z" }) }),
    'Activity A10039: Planned Duration "five" isn\'t a number': p6({ activities: activity(10039, { PlannedDuration: "five" }) }),
    'Activity "A 10": an Activity ID can\'t have a space': p6({ activities: activity(10039, { Id: "A 10" }) }),
    "Activity A10039: Mandatory Start isn't in OpenCPM yet (CPM-22)": p6({ activities: activity(10039, { PrimaryConstraintDate: "2027-03-02T08:00:00", PrimaryConstraintType: "Mandatory Start" }) }),
    'Relationship A10020 to A10039: OpenCPM doesn\'t know the type "Finish-Start"': p6({ activities: activity(10020) + activity(10039) + relationship("Finish-Start") }),
    'Calendar "5-Day Week": the exception date "12/25/2026" isn\'t a date as P6 writes it': p6({ calendar: badDate, activities: activity(10039) }).replace("<Name>Standard</Name>", "<Name>5-Day Week</Name>"),
  };

  for (const [i, [message, text]] of Object.entries(DEMOS).entries()) {
    test(`one line says what stopped the import: ${message}`, () => {
      const file = scratchFile(`demo-${i}.xml`, text);
      const folder = join(scratch, `demo-${i}`);
      assert.deepEqual(opencpm("import", "p6-xml", file, folder), { status: 1, stdout: "", stderr: `opencpm: ${file} can't be imported: ${message}\n` });
      assert.equal(existsSync(folder), false);
    });
  }

  test("three problems are counted and listed, one to a line, and nothing is written", () => {
    const folder = join(scratch, "three");
    const file = scratchFile("three.xml", p6({ activities: activity(10020, { PlannedDuration: "five" }) + activity(10030, { PlannedDuration: "-8" }) + activity(10039, { Id: "A 10" }) }));
    assert.deepEqual(opencpm("import", "p6-xml", file, folder), {
      status: 1,
      stdout: "",
      stderr: [
        `opencpm: ${file} can't be imported (3 problems):`,
        '  Activity A10020: Planned Duration "five" isn\'t a number',
        '  Activity A10030: Planned Duration "-8" can\'t be negative',
        `  Activity "A 10": an Activity ID can't have a space`,
        "",
      ].join("\n"),
    });
    assert.equal(existsSync(folder), false);
  });

  test("140,000 problems are all listed", () => {
    const folder = join(scratch, "many");
    const workTimes = el("WorkTime", el("Start", "08:15:00") + el("Finish", "16:30:00")).repeat(70_000);
    const exception = el("HolidayOrExceptions", el("HolidayOrException", el("Date", "2027-03-06T00:00:00") + workTimes));
    const file = scratchFile("many.xml", p6({ calendar: exception, activities: activity(10039) }));
    const { status, stderr } = opencpm("import", "p6-xml", file, folder);
    const [first, ...problems] = stderr.trimEnd().split("\n");
    assert.deepEqual([status, first, problems.length], [1, `opencpm: ${file} can't be imported (140000 problems):`, 140_000]);
    assert.equal(existsSync(folder), false);
  });

  test("the usage text lists all four commands", () => {
    for (const args of [["import", "p6-xml"], ["export", "p6-xml"], ["export", "xer", CLINIC]]) {
      const { status, stderr } = opencpm(...args);
      assert.equal(status, 2, JSON.stringify(args));
      for (const command of ["opencpm check", "opencpm schedule", "opencpm import p6-xml", "opencpm export p6-xml"]) assert.ok(stderr.includes(command), command);
    }
  });

  test("an empty file or folder argument gets the usage text, never a write into the current folder", () => {
    const file = scratchFile("empty-folder.xml", ONE_OF_EACH);
    for (const args of [[file, ""], ["", join(scratch, "empty-file")]]) {
      const { status, stdout } = spawnSync(process.execPath, [MAIN, "import", "p6-xml", ...args], { encoding: "utf8", cwd: scratch });
      assert.equal(status, 2, JSON.stringify(args));
      assert.equal(stdout, "");
    }
    assert.equal(existsSync(join(scratch, "project.cpm")), false);
  });
});

function scratchFolder(name: string, activities: string, options = "    out-of-sequence progress-override\n"): string {
  const folder = join(scratch, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "project.cpm"), `project "Test"\n    id T1\n    start 2027-01-04\n    data-date 2027-03-01\n    calendar std\n${options}`);
  writeFileSync(join(folder, "std.cpm"), 'calendar std "Standard"\n    hours-per-day 8\n    mon-fri 07:00-11:00 12:00-16:00\n');
  writeFileSync(join(folder, "activities.cpm"), activities);
  return folder;
}

describe("opencpm export p6-xml", () => {
  test("the clinic prints as XML the P6 reader reads, and warns of the two options P6 Professional ignores", () => {
    const { status, stdout, stderr } = opencpm("export", "p6-xml", CLINIC);
    assert.equal(
      stderr,
      "project.cpm:1 C1002 P6 Professional ignores the out-of-sequence setting and uses Retained Logic; after import, set Progress Override in Schedule Options\n" +
        "project.cpm:1 C1002 P6 Professional ignores the lag calendar and uses Predecessor Activity Calendar; after import, set Successor Activity Calendar in Schedule Options\n",
    );
    assert.equal(status, 0);
    const { read, diagnostics } = importP6Xml(stdout);
    assert.deepEqual(diagnostics, []);
    assert.equal(read?.schedule.project.id, "CLINIC");
    assert.equal(read?.schedule.activities.length, 6);
  });

  test("a schedule at P6 Professional's options prints the XML with nothing on standard error", () => {
    const folder = scratchFolder("export-clean", `A1 "One" 1d\n`, "    out-of-sequence retained-logic\n    lag-calendar predecessor\n");
    const { status, stdout, stderr } = opencpm("export", "p6-xml", folder);
    assert.equal(stderr, "");
    assert.equal(status, 0);
    assert.equal(importP6Xml(stdout).read?.schedule.activities.length, 1);
  });

  test("a schedule that doesn't load is reported in check's format, and nothing is printed", () => {
    const folder = scratchFolder("export-load-error", `wbs A "${"x".repeat(101)}"\n\nA1 "One" 1d\n`);
    assert.deepEqual(opencpm("export", "p6-xml", folder), {
      status: 1,
      stdout: "",
      stderr: "activities.cpm:1 C0108 The WBS name is 101 characters long; P6 holds at most 100\n",
    });
  });

  test("criterion 25: an EPS code is written as a Project code, with C1003 on standard error, and the export exits 0", () => {
    const folder = scratchFolder("export-eps", `A1 "One" 1d\n    codes Zone=N\n`, "    out-of-sequence retained-logic\n    lag-calendar predecessor\n");
    writeFileSync(join(folder, "zone.cpm"), "code Zone\n    scope eps\n    value N\n");
    const { status, stdout, stderr } = opencpm("export", "p6-xml", folder);
    assert.equal(stderr, 'zone.cpm:1 C1003 "Zone" is an EPS code; the export writes it as a Project code\n');
    assert.equal(status, 0);
    assert.equal(importP6Xml(stdout).read?.schedule.codes[0]?.scope, "project");
  });

  test("a folder that doesn't exist is refused", () => {
    const folder = join(scratch, "no-such-folder");
    assert.deepEqual(opencpm("export", "p6-xml", folder), { status: 2, stdout: "", stderr: `opencpm: ${folder} is not a folder\n` });
  });
});
