import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProject } from "@opencpm/lang";
import { calendarIdMaker } from "../src/calendarIds.ts";

const idsFor = (names: string[]) => names.map(calendarIdMaker());

const SIXTY = "Two Shift Weekday Calendar With Holidays For Tower Expansion";

test("P6 calendar names become OpenCPM calendar IDs", () => {
  assert.equal(SIXTY.length, 60);
  assert.deepEqual(idsFor(["Calendar", "_5Day", "", SIXTY, "5x8, with holidays", "  ---  "]), [
    "cal-calendar",
    "cal-_5day",
    "cal",
    "two-shift-weekday-calendar-with-holid",
    "5x8-with-holidays",
    "cal-2",
  ]);
  assert.equal(idsFor([SIXTY])[0]?.length, 37);
});

test("a calendar named for a reserved word gets an ID that isn't one", () => {
  assert.deepEqual(idsFor(["project", "calendar", "code", "wbs", "Code"]), ["cal-project", "cal-calendar", "cal-code", "cal-wbs", "cal-code-2"]);
});

test("names that slug alike get -2, -3 in order", () => {
  assert.deepEqual(idsFor(["5 Day", "5-Day", "5_Day", "5 DAY"]), ["5-day", "5-day-2", "5_day", "5-day-3"]);
  assert.deepEqual(idsFor(["A", "a-2", "a"]), ["a", "a-2", "a-3"]);
});

test("every reader calendar ID parses as an OpenCPM calendar ID", () => {
  const names = ["Calendar", "_5Day", "", SIXTY, SIXTY, "wbs", "code", "Project", "7 Day (24hr)", "Ñandú"];
  const files = idsFor(names).map((id, i) => ({ path: `c${i}.cpm`, source: `calendar ${id} "x"\n    hours-per-day 8\n    mon 08:00-16:00\n` }));
  const project = { path: "p.cpm", source: `project "P"\n    id P\n    start 2027-01-04\n    data-date 2027-01-04\n    calendar cal\n    out-of-sequence progress-override\n` };
  const { diagnostics } = parseProject([project, ...files]);
  assert.deepEqual(diagnostics, []);
  for (const id of idsFor(names)) assert.ok(id.length <= 40, id);
});
