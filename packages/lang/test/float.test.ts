import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { momentFrom } from "../src/compiler/calendar.ts";
import { criticalPath, freeFloat, isCritical, totalFloat } from "../src/compiler/float.ts";
import { calendarIdSchema } from "../src/schema/ids.ts";
import { localDateTimeSchema } from "../src/schema/time.ts";
import { calendarFor } from "../testkit/index.ts";
import { generate } from "./helpers/generate.ts";
import { calculatedOf, passesOf, scheduleOf, withBasics, type Files } from "./helpers/project.ts";

const at = (text: string) => momentFrom(localDateTimeSchema.parse(text));
const projectWith = (lines: string) =>
  `project "Clinic"\n    id CLINIC\n    start 2027-01-04\n    data-date 2027-03-01\n    calendar 5day\n    out-of-sequence progress-override\n${lines}`;
const run = (activities: string, extra: Files = {}) => passesOf(withBasics({ ...extra, "activities.cpm": activities }));

describe("AC 55: total float", () => {
  test("given dates whose start and finish float differ, each kind returns its own", () => {
    const calendar = calendarFor(scheduleOf(withBasics({})), calendarIdSchema.parse("5day"));
    const early = { start: at("2027-03-01T08:00"), finish: at("2027-03-02T16:00") };
    const late = { start: at("2027-03-03T08:00"), finish: at("2027-03-05T16:00") };
    assert.deepEqual(
      (["start", "finish", "smallest"] as const).map((kind) => totalFloat(calendar, early, late, kind)),
      [960, 1440, 960],
    );
  });

  test("a calculated schedule gives equal start and finish float on every activity", () => {
    const { graph, early, late } = passesOf(generate(500));
    graph.nodes.forEach((node, i) => {
      const e = early[i];
      const l = late[i];
      assert.ok(e && l);
      assert.equal(totalFloat(node.calendar, e, l, "start"), totalFloat(node.calendar, e, l, "finish"), node.activity.id);
    });
  });
});

describe("AC 56: free float", () => {
  test("the smallest gap to a counted successor, here one not started through FS and one in progress through FF", () => {
    const activities = [
      `P "Predecessor" 2d`,
      `S1 "Waits" 3d\n    preds P FS\n    constraint start-on-or-after 2027-03-04`,
      `S2 "Started, FF" 4d\n    preds P FF\n    progress started 2027-02-22 remaining 4d`,
      `S3 "Started, FS is moot" 2d\n    preds P FS\n    progress started 2027-02-22 remaining 1d`,
    ].join("\n\n");
    const { graph, early, finish, indexOf } = run(`${activities}\n`);
    assert.equal(freeFloat(graph, indexOf("P"), early, finish), 480);
  });

  test("measured on the predecessor's calendar, so its Sunday counts before a Monday successor on five days", () => {
    const sevenDay = `calendar 7day "Seven"\n    hours-per-day 8\n    mon-sun 08:00-16:00\n`;
    const { graph, early, finish, indexOf } = run(`P "Six days" 6d\n    calendar 7day\n\nS "Monday" 1d\n    preds P FS\n`, { "calendars/7day.cpm": sevenDay });
    assert.equal(freeFloat(graph, indexOf("P"), early, finish), 480);
  });

  test("with no counted successor, the gap from its early finish to the project finish", () => {
    const { graph, early, finish, indexOf } = run(`A "Short" 1d\n\nB "Long" 5d\n`);
    assert.equal(freeFloat(graph, indexOf("A"), early, finish), 4 * 480);
  });
});

describe("AC 57 and AC 58: critical", () => {
  const ACTIVITIES = `L "Longest" 20d\n\nA "Ten days" 10d\n\nE "Also ten" 10d\n\nC "Just over" 9d7h\n\nD "Fifteen" 15d\n`;

  test("float-at-most 10d marks exactly the activities with total float of 10d or less, and the critical path runs in early start, early finish, ID order", () => {
    const { schedule, graph, early, late } = run(ACTIVITIES, { "project.cpm": projectWith("    critical float-at-most 10d\n") });
    const marked = graph.nodes.map((node, i) => {
      const float = totalFloat(node.calendar, early[i]!, late[i]!, "finish");
      return { id: node.activity.id, early: early[i]!, critical: isCritical(float, schedule.project.options.critical) };
    });
    assert.deepEqual(Object.fromEntries(marked.map((m) => [m.id, m.critical])), { L: true, A: true, E: true, C: false, D: true });
    assert.deepEqual(criticalPath(marked.filter((m) => m.critical)), ["A", "E", "D", "L"]);
  });

  test("longest-path keeps the dates and leaves critical out", () => {
    const { schedule, early, late } = run(ACTIVITIES, { "project.cpm": projectWith("    critical longest-path\n") });
    assert.ok(early.every(Boolean) && late.every(Boolean));
    assert.equal(isCritical(0, schedule.project.options.critical), undefined);
  });

  test("longest-path calculates with dates, without critical or the critical path, and with limitation C0913", () => {
    const calculated = calculatedOf(withBasics({ "project.cpm": projectWith("    critical longest-path\n"), "activities.cpm": ACTIVITIES }));
    assert.ok(calculated.activities.every((a) => a.result === "scheduled" && !("critical" in a)));
    assert.equal("criticalPath" in calculated, false);
    assert.deepEqual(
      calculated.diagnostics.filter((d) => d.severity === "limitation").map((d) => d.code),
      ["C0913"],
    );
  });
});
