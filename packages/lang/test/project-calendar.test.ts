import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { ErrorDiagnostic } from "../src/schema/diagnostic.ts";
import { CRITICAL_KINDS, LAG_CALENDARS, OUT_OF_SEQUENCE, SS_LAG_FROM, TOTAL_FLOAT, YES_NO } from "../src/schema/keywords.ts";
import { parseCalendarFile } from "../src/parser/calendarFile.ts";
import { readLines, reportInto } from "../src/parser/lines.ts";
import { parseProjectFile } from "../src/parser/projectFile.ts";
import { FIVE_DAY, PROJECT, compiledOf, parse, withBasics } from "./helpers/project.ts";

function project(source: string) {
  const diagnostics: ErrorDiagnostic[] = [];
  const report = reportInto(diagnostics, "project.batten");
  const parsed = parseProjectFile(readLines({ path: "project.batten", source }, report), report, () => 8);
  return { parsed, codes: diagnostics.map((d) => d.code), diagnostics };
}

function calendar(source: string) {
  const diagnostics: ErrorDiagnostic[] = [];
  const report = reportInto(diagnostics, "cal.batten");
  const parsed = parseCalendarFile(readLines({ path: "cal.batten", source }, report), report);
  return { parsed, codes: diagnostics.map((d) => d.code), diagnostics };
}

const REQUIRED = ["    start 2027-01-04", "    data-date 2027-03-01", "    calendar 5day", "    out-of-sequence progress-override"];
const projectWith = (...lines: string[]) => ['project "Clinic"', ...REQUIRED, ...lines].join("\n");

describe("project file", () => {
  test("the four required lines are enough", () => {
    const { parsed, codes } = project(projectWith());
    assert.deepEqual(codes, []);
    assert.deepEqual(parsed, {
      name: "Clinic",
      start: { date: "2027-01-04" },
      dataDate: { date: "2027-03-01" },
      calendar: "5day",
      options: { outOfSequence: "progress-override" },
      line: 1,
    });
  });

  test("each missing required line gives B0109", () => {
    for (const missing of REQUIRED) {
      const source = ['project "Clinic"', ...REQUIRED.filter((line) => line !== missing)].join("\n");
      const { parsed, diagnostics } = project(source);
      assert.equal(parsed, undefined);
      assert.deepEqual(
        diagnostics.map((d) => [d.code, d.where]),
        [["B0109", { file: "project.batten", line: 1 }]],
        missing,
      );
    }
  });

  test("a data date with a time keeps it", () => {
    const { parsed } = project(['project "Clinic"', "    start 2027-01-04", "    data-date 2027-03-01 17:00", "    calendar 5day", "    out-of-sequence progress-override"].join("\n"));
    assert.deepEqual(parsed?.dataDate, { date: "2027-03-01", clock: "17:00" });
  });

  const OPTIONS: [string, readonly string[]][] = [
    ["out-of-sequence", OUT_OF_SEQUENCE],
    ["lag-calendar", LAG_CALENDARS],
    ["ss-lag-from", SS_LAG_FROM],
    ["total-float", TOTAL_FLOAT],
    ["open-ends-critical", YES_NO],
  ];

  for (const [keyword, values] of OPTIONS) {
    test(`${keyword} accepts exactly ${values.join(", ")}`, () => {
      const others = REQUIRED.filter((line) => !line.includes(keyword));
      for (const value of values) {
        assert.deepEqual(project(['project "Clinic"', ...others, `    ${keyword} ${value}`].join("\n")).codes, [], value);
      }
      const { diagnostics } = project(['project "Clinic"', ...others, `    ${keyword} sometimes`].join("\n"));
      assert.deepEqual(diagnostics.map((d) => d.code), ["B0302"]);
      for (const value of values) assert.match(diagnostics[0]!.message, new RegExp(`\\b${value}\\b`));
    });
  }

  test(`critical accepts exactly ${CRITICAL_KINDS.join(" and ")}`, () => {
    assert.deepEqual(project(projectWith("    critical float-at-most 10d")).parsed?.options.critical, { kind: "float-at-most", threshold: { days: 10, hours: 0, minutes: 0 } });
    assert.deepEqual(project(projectWith("    critical longest-path")).parsed?.options.critical, { kind: "longest-path" });
    const { diagnostics } = project(projectWith("    critical sometimes"));
    assert.deepEqual(diagnostics.map((d) => d.code), ["B0302"]);
    assert.match(diagnostics[0]!.message, /float-at-most, longest-path/);
    assert.deepEqual(project(projectWith("    critical float-at-most")).codes, ["B0203"]);
    assert.deepEqual(project(projectWith("    critical longest-path 10d")).codes, ["B0302"]);
  });

  test("open-ends-critical reads as a yes or no", () => {
    assert.equal(project(projectWith("    open-ends-critical yes")).parsed?.options.openEndsCritical, true);
    assert.equal(project(projectWith("    open-ends-critical no")).parsed?.options.openEndsCritical, false);
  });

  test("the WBS separator is one character, never a letter, digit, space or quote", () => {
    assert.equal(project(projectWith("    wbs-separator -")).parsed?.wbsSeparator, "-");
    assert.equal(project(projectWith('    wbs-separator "/"')).parsed?.wbsSeparator, "/");
    for (const bad of ["a", "1", "--", '" "']) {
      assert.deepEqual(project(projectWith(`    wbs-separator ${bad}`)).codes, ["B0302"], bad);
    }
  });

  test("wbs-separator . restates the default and is accepted", () => {
    for (const dot of [".", '"."']) {
      const { parsed, codes } = project(projectWith(`    wbs-separator ${dot}`));
      assert.deepEqual(codes, [], dot);
      assert.equal(parsed?.wbsSeparator, ".");
    }
  });

  test("an unknown property gives B0105 with a suggestion", () => {
    const { diagnostics } = project(projectWith("    data-dat 2027-03-01"));
    assert.deepEqual(diagnostics.map((d) => [d.code, d.suggestion]), [["B0105", "data-date"]]);
  });

  test("a property written twice gives B0106", () => {
    assert.deepEqual(project(projectWith("    start 2027-01-05")).codes, ["B0106"]);
  });
});

const calendarWith = (...lines: string[]) => ['calendar 5day "Standard"', "    hours-per-day 8", ...lines].join("\n");

describe("calendar file", () => {
  test("the spec's calendar", () => {
    const { parsed, codes } = calendar(
      calendarWith("    mon-fri 08:00-12:00 13:00-17:00", "    sat 08:00-12:00", '    holiday 2027-05-31 "Memorial Day"', '    work 2027-03-06 07:00-15:00 "Concrete pour"'),
    );
    assert.deepEqual(codes, []);
    const shifts = [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "17:00" }];
    assert.deepEqual(parsed, {
      id: "5day",
      name: "Standard",
      hoursPerDay: 8,
      week: { mon: shifts, tue: shifts, wed: shifts, thu: shifts, fri: shifts, sat: [{ start: "08:00", end: "12:00" }] },
      exceptions: [
        { date: "2027-05-31", kind: "holiday", name: "Memorial Day" },
        { date: "2027-03-06", kind: "work", periods: [{ start: "07:00", end: "15:00" }], name: "Concrete pour" },
      ],
      source: { file: "cal.batten", line: 1 },
    });
  });

  test("a list of days, and exceptions with no name", () => {
    const { parsed, codes } = calendar(calendarWith("    mon,wed,fri 08:00-16:00", "    holiday 2027-05-31", "    work 2027-03-06 07:00-11:00 12:00-15:00"));
    assert.deepEqual(codes, []);
    assert.deepEqual(Object.keys(parsed?.week ?? {}), ["mon", "wed", "fri"]);
    assert.deepEqual(parsed?.exceptions, [
      { date: "2027-05-31", kind: "holiday" },
      { date: "2027-03-06", kind: "work", periods: [{ start: "07:00", end: "11:00" }, { start: "12:00", end: "15:00" }] },
    ]);
  });

  test("missing hours-per-day gives B0402", () => {
    assert.deepEqual(calendar('calendar 5day "Standard"\n    mon-fri 08:00-16:00').codes, ["B0402"]);
  });

  test("hours-per-day of 0, 25 and 7.3 give B0407; 0.5, 7.5 and 24 are accepted", () => {
    for (const bad of ["0", "25", "7.3", "eight"]) {
      assert.deepEqual(calendar(`calendar 5day "Standard"\n    hours-per-day ${bad}\n    mon 08:00-16:00`).codes, ["B0407"], bad);
    }
    for (const good of ["0.5", "7.5", "24"]) {
      assert.equal(calendar(`calendar 5day "Standard"\n    hours-per-day ${good}\n    mon 08:00-16:00`).parsed?.hoursPerDay, Number(good));
    }
  });

  test("fri-mon and mnd give B0408", () => {
    assert.deepEqual(calendar(calendarWith("    fri-mon 08:00-16:00")).codes, ["B0408"]);
    assert.deepEqual(calendar(calendarWith("    mnd 08:00-16:00")).codes, ["B0408"]);
    assert.deepEqual(calendar(calendarWith("    mon,mon 08:00-16:00")).codes, ["B0408"]);
  });

  test("a misspelled property gives B0105, not B0408", () => {
    const { diagnostics } = calendar(calendarWith("    holliday 2027-05-31"));
    assert.deepEqual(diagnostics.map((d) => [d.code, d.suggestion]), [["B0105", "holiday"]]);
  });

  test("mon on two lines gives B0406", () => {
    assert.deepEqual(calendar(calendarWith("    mon-fri 08:00-16:00", "    mon 09:00-12:00")).codes, ["B0406"]);
  });

  test("24:00 is accepted as a period's end and rejected as a start", () => {
    const { parsed, codes } = calendar(calendarWith("    mon-sun 00:00-24:00"));
    assert.deepEqual(codes, []);
    assert.deepEqual(parsed?.week.sun, [{ start: "00:00", end: "24:00" }]);
    assert.deepEqual(calendar(calendarWith("    mon 24:00-24:00")).codes, ["B0202"]);
  });

  test("a bad period gives B0202", () => {
    for (const bad of ["8:00-16:00", "08:00", "08:00-16:60", "08:00-12:00-13:00"]) {
      assert.deepEqual(calendar(calendarWith(`    mon ${bad}`)).codes, ["B0202"], bad);
    }
  });

  test("a calendar file holding a second block gives B0104", () => {
    assert.deepEqual(calendar(calendarWith("    mon 08:00-16:00", 'A1 "x" 1d')).codes, ["B0104"]);
  });
});

describe("project checks on text", () => {
  const codesFor = (files: Record<string, string>) => parse(files).diagnostics.map((d) => d.code);
  const withCalendar = (calendar: string, ...more: [string, string][]) => codesFor({ "project.batten": PROJECT, "calendars/5day.batten": calendar, ...Object.fromEntries(more) });

  test("an unknown project calendar gives B0301", () => {
    assert.deepEqual(codesFor({ "project.batten": PROJECT.replace("calendar 5day", "calendar 7day"), "calendars/5day.batten": FIVE_DAY }), ["B0301"]);
  });

  test("a duplicate calendar ID gives B0401", () => {
    assert.deepEqual(withCalendar(FIVE_DAY, ["calendars/again.batten", FIVE_DAY]), ["B0401"]);
  });

  test("08:00-07:00 and overlapping periods give B0403", () => {
    assert.deepEqual(withCalendar(`${FIVE_DAY}    sat 08:00-07:00\n`), ["B0403"]);
    assert.deepEqual(withCalendar(`${FIVE_DAY}    sat 08:00-12:00 11:00-16:00\n`), ["B0403"]);
  });

  test("a week with no work gives B0404", () => {
    assert.deepEqual(withCalendar('calendar 5day "Standard"\n    hours-per-day 8\n    work 2027-03-06 08:00-16:00\n'), ["B0404"]);
  });

  test("two exception lines for one date give B0405", () => {
    assert.deepEqual(withCalendar(`${FIVE_DAY}    holiday 2027-05-31\n    work 2027-05-31 08:00-12:00\n`), ["B0405"]);
  });
});

describe("AC 16: the data date before the start", () => {
  test("gives warning B0303, and the schedule still compiles", () => {
    const early = `project "Clinic"\n    start 2027-03-15\n    data-date 2027-03-01\n    calendar 5day\n    out-of-sequence progress-override\n`;
    const compiled = compiledOf(withBasics({ "project.batten": early }));
    assert.equal(compiled.calculated, true);
    assert.deepEqual(
      compiled.diagnostics.map((d) => [d.code, d.severity, d.where]),
      [["B0303", "warning", { file: "project.batten", line: 1 }]],
    );
  });
});
