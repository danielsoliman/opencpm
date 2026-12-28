import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cpuMs, MAX_TIME_RATIO, timeRatio } from "@opencpm/lang/testkit";
import { parseProject } from "@opencpm/lang";
import { calculate } from "../../lang/test/helpers/calculate.ts";
import { checkReport } from "../src/report.ts";

const FIVE_DAY = `calendar 5day "Standard"
    hours-per-day 8
    mon-fri 07:00-11:00 12:00-16:00
`;
const TEN_HOUR = `calendar 4x10 "Four Tens"
    hours-per-day 10
    mon-thu 07:00-12:00 13:00-18:00
`;

function reportOf(activities: string, { outOfSequence = "retained-logic", options = "" } = {}): string[] {
  const project = `project "Clinic"
    id CLINIC
    start 2027-01-04
    data-date 2027-03-08
    calendar 5day
    out-of-sequence ${outOfSequence}
${options}`;
  const files = { "project.cpm": project, "5day.cpm": FIVE_DAY, "4x10.cpm": TEN_HOUR, "utilities.cpm": activities };
  const { schedule, diagnostics } = parseProject(Object.entries(files).map(([path, source]) => ({ path, source })));
  assert.deepEqual(diagnostics, []);
  assert.ok(schedule);
  return checkReport(schedule, calculate(schedule));
}

function listIn(report: readonly string[]): string[] {
  const start = report.findIndex((line) => line.startsWith("Expected finishes:"));
  return start === -1 ? [] : report.slice(start);
}

const IN_PROGRESS = `A2100 "Install Underground Utilities" 15d
    progress started 2027-02-22 expected-finish 2027-03-12
`;

describe("the list of expected finishes in check", () => {
  test("comes last, after the critical path, with the date, the finish, the durations and the total float", () => {
    const report = reportOf(IN_PROGRESS);
    assert.deepEqual(listIn(report), [
      "Expected finishes:",
      "  ID     Expected          Finish            Planned  Remaining  At Completion  Total Float",
      "  A2100  2027-03-12 16:00  2027-03-12 16:00  15d      5d         15d            0d",
    ]);
    assert.deepEqual(report.slice(-6, -3), ["Critical path:", "  ID     Start             Finish            Total Float", "  A2100  2027-03-08 07:00  2027-03-12 16:00  0d"]);
  });

  test("isn't printed when the schedule has none", () => {
    const report = reportOf(IN_PROGRESS.replace("expected-finish 2027-03-12", "remaining 5d"));
    assert.deepEqual(listIn(report), []);
    assert.equal(report.at(-1), "  A2100  2027-03-08 07:00  2027-03-12 16:00  0d");
  });

  test("has activities that haven't started and milestones too, by date and then Activity ID, each on its own calendar's days", () => {
    const activities = `M2900 "Utilities Complete" milestone finish
    preds A2200 FS
    expected-finish 2027-03-31

A2200 "Install Storm Drain" 10d
    preds A2100 FS
    expected-finish 2027-03-26

${IN_PROGRESS}
A2050 "Pothole Utilities" 1d
    calendar 4x10
    expected-finish 2027-03-10

A2000 "Survey" 2d
    expected-finish 2027-03-12

A2300 "Plain" 3d
`;
    assert.deepEqual(listIn(reportOf(activities)), [
      "Expected finishes:",
      "  ID     Expected          Finish            Planned  Remaining  At Completion  Total Float",
      "  A2050  2027-03-10 18:00  2027-03-10 18:00  3d       3d         3d             11d8h",
      "  A2000  2027-03-12 16:00  2027-03-12 16:00  5d       5d         5d             13d",
      "  A2100  2027-03-12 16:00  2027-03-12 16:00  15d      5d         15d            3d",
      "  A2200  2027-03-26 16:00  2027-03-26 16:00  10d      10d        10d            3d",
      "  M2900  2027-03-31 16:00  2027-03-31 16:00  0d       0d         0d             0d",
    ]);
  });

  test("shows where logic holds one past its date", () => {
    const [, , row] = listIn(reportOf(`A1000 "Excavate" 9d\n\n${IN_PROGRESS.replace("15d\n", "15d\n    preds A1000 FF\n")}`));
    assert.equal(row, "  A2100  2027-03-12 16:00  2027-03-18 16:00  15d      5d         15d            0d");
  });

  test("says so when the dates aren't calculated, and still lists them on a Longest Path schedule", () => {
    assert.deepEqual(listIn(reportOf(IN_PROGRESS, { outOfSequence: "actual-dates" })), ["Expected finishes: not calculated"]);
    assert.equal(listIn(reportOf(IN_PROGRESS, { options: "    critical longest-path\n" })).length, 3);
  });
});

test(`the report on 20,000 expected finishes takes at most ${MAX_TIME_RATIO} times as long as on 2,000, and lists all 20,000`, () => {
  const calculated = (count: number) => {
    const activities = Array.from({ length: count }, (_, n) => `A${n} "Activity ${n}" 15d\n    progress started 2027-02-22 expected-finish 2027-03-${10 + (n % 20)}\n`).join("\n");
    const { schedule } = parseProject([
      { path: "project.cpm", source: 'project "Big"\n    id BIG\n    start 2027-01-04\n    data-date 2027-03-08\n    calendar 5day\n    out-of-sequence retained-logic\n' },
      { path: "5day.cpm", source: FIVE_DAY },
      { path: "activities.cpm", source: activities },
    ]);
    assert.ok(schedule);
    return { schedule, result: calculate(schedule) };
  };
  const [small, big] = [calculated(2000), calculated(20000)];
  const { smallMs, bigMs, ratio } = timeRatio(() => checkReport(small.schedule, small.result), () => checkReport(big.schedule, big.result), cpuMs);
  assert.ok(ratio <= MAX_TIME_RATIO, `2,000 took ${smallMs.toFixed(0)} ms and 20,000 took ${bigMs.toFixed(0)} ms: ${ratio.toFixed(1)} times`);
  assert.equal(listIn(checkReport(big.schedule, big.result)).length, 20002);
});
