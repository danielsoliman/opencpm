import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Schedule } from "@opencpm/lang";
import { calculate } from "../../lang/test/helpers/calculate.ts";
import { answersFile, answersFrom, answersFromPrimaveraCloud, type Answer, type ScheduledAnswer } from "../testkit/answers.ts";
import { checkAgainstAnswers } from "../testkit/check.ts";
import { ANSWERED_BY_PRIMAVERA_CLOUD, loadCpm } from "./fixtures.ts";

const REFRESH = "Primavera Cloud is the answer key: never edit its answers. CLAUDE.md, \"Primavera Cloud's answers\", says how to refresh them";

describe("the dates, float and critical flags Primavera Cloud calculated", () => {
  for (const { name, schedule: load, answersPath } of ANSWERED_BY_PRIMAVERA_CLOUD) {
    test(`${name}: every early and late date, total float, free float and critical flag matches`, (t) => {
      const schedule = load();
      const answers = answersFrom(readFileSync(answersPath, "utf8"));
      const differences = checkAgainstAnswers(schedule, calculate(schedule), answers);
      if (differences.length > 0) t.diagnostic(REFRESH);
      assert.deepEqual(differences, []);
    });
  }
});

describe("checking against Primavera Cloud's answers", () => {
  const FILES = {
    "project.cpm": `project "Probe"
    id PROBE
    start 2027-01-04
    data-date 2027-01-04
    calendar 5day
    out-of-sequence retained-logic
`,
    "5day.cpm": `calendar 5day "Standard"
    hours-per-day 8
    mon-fri 08:00-16:00
`,
    "activities.cpm": `A "Work" 1d

M "Done" milestone finish
    preds A FS
`,
  };
  const schedule = loadCpm(FILES);
  const calculated = calculate(schedule);
  const row = (activityCode: string, own: Record<string, unknown> = {}) => ({
    activityCode,
    projectId: 1234567,
    earlyStart: "2027-01-04T08:00:00",
    earlyFinish: "2027-01-04T16:00:00",
    lateStart: "2027-01-04T08:00:00",
    lateFinish: "2027-01-04T16:00:00",
    totalFloat: 0,
    freeFloat: 0,
    critical: true,
    ...own,
  });
  const rows = [row("A"), row("M", { earlyStart: null, lateStart: null })];
  const answers = answersFromPrimaveraCloud(rows);
  const changed = (change: Partial<ScheduledAnswer>) =>
    checkAgainstAnswers(schedule, calculated, answers.map((answer) => (answer.id === "A" && !("result" in answer) ? { ...answer, ...change } : answer)));

  test("a finish milestone's blank start dates aren't compared, and everything else matches", () => {
    assert.deepEqual(changed({}), []);
  });

  test("a different total float, free float or critical flag is a difference", () => {
    assert.deepEqual(changed({ totalFloatHours: 8 }), [{ id: "A", field: "totalFloatHours", p6: 8, computed: 0 }]);
    assert.deepEqual(changed({ freeFloatHours: 0.5 }), [{ id: "A", field: "freeFloatHours", p6: 0.5, computed: 0 }]);
    assert.deepEqual(changed({ critical: false }), [{ id: "A", field: "critical", p6: false, computed: true }]);
  });

  test("an activity without an answer, an answer without an activity, or a blank date that isn't a milestone's fails", () => {
    assert.throws(() => checkAgainstAnswers(schedule, calculated, answers.slice(1)), /no answer for A/);
    assert.throws(() => checkAgainstAnswers(schedule, calculated, [...answers, ...answersFromPrimaveraCloud([row("Z")])]), /doesn't have Z/);
    assert.throws(() => checkAgainstAnswers(schedule, calculated, answersFromPrimaveraCloud([row("A", { lateStart: null }), rows[1]])), /A has no lateStart/);
  });

  test("a complete activity is compared by its actual dates alone, though Primavera Cloud gives it early and late dates and blank float", () => {
    const actuals = { actualStart: "2027-01-04T08:00:00", actualFinish: "2027-01-04T16:00:00" };
    const complete = answersFromPrimaveraCloud([row("A", { activityStatus: "COMPLETED", totalFloat: null, freeFloat: null, critical: false, ...actuals }), rows[1]]);
    const done = loadCpm({
      ...FILES,
      "project.cpm": FILES["project.cpm"].replace("data-date 2027-01-04", "data-date 2027-01-05"),
      "activities.cpm": FILES["activities.cpm"].replace("1d\n", "1d\n    progress complete 2027-01-04 2027-01-04\n"),
    });
    const differencesOnA = (own: Schedule, given: readonly Answer[]) => checkAgainstAnswers(own, calculate(own), given).filter(({ id }) => id === "A");
    assert.deepEqual(differencesOnA(done, complete), []);
    assert.deepEqual(differencesOnA(done, answersFrom(answersFile(complete).replace("T16:00", "T15:00"))), [
      { id: "A", field: "actualFinish", p6: "2027-01-04T15:00", computed: "2027-01-04T16:00" },
    ]);
    assert.deepEqual(differencesOnA(schedule, complete).map(({ field }) => field), ["actualStart", "actualFinish"]);
    assert.deepEqual(differencesOnA(done, answers).map(({ field }) => field), ["earlyStart", "earlyFinish", "lateStart", "lateFinish", "totalFloatHours", "freeFloatHours", "critical"]);
  });

  test("a complete start milestone's blank finish isn't compared, and a blank actual date on any other complete activity fails", () => {
    const done = loadCpm({
      ...FILES,
      "project.cpm": FILES["project.cpm"].replace("data-date 2027-01-04", "data-date 2027-01-05"),
      "activities.cpm": `A "Work" 1d\n    progress complete 2027-01-04 2027-01-04\n\nM "Begin" milestone start\n    progress complete 2027-01-04\n`,
    });
    const actualStart = "2027-01-04T08:00:00";
    const began = row("M", { activityStatus: "COMPLETED", actualStart, actualFinish: null });
    const given = (actualFinish: string | null) => answersFromPrimaveraCloud([row("A", { activityStatus: "COMPLETED", actualStart, actualFinish }), began]);
    assert.deepEqual(checkAgainstAnswers(done, calculate(done), given("2027-01-04T16:00:00")), []);
    assert.throws(() => checkAgainstAnswers(done, calculate(done), given(null)), /A has no actualFinish/);
  });

  test("each status of a level of effort is read with its own fields, without the free float and critical flag Primavera Cloud always sends as 0 and false", () => {
    const actualStart = "2027-01-04T08:00:00";
    const levelOfEffort = (activityStatus: string, own: Record<string, unknown> = {}) =>
      row(`L-${activityStatus}`, { activityType: "LEVEL_OF_EFFORT", activityStatus, remainingDuration: 8, critical: false, actualStart: null, actualFinish: null, ...own });
    const dates = { earlyStart: "2027-01-04T08:00", earlyFinish: "2027-01-04T16:00", lateStart: "2027-01-04T08:00", lateFinish: "2027-01-04T16:00", totalFloatHours: 0 };
    const open = [levelOfEffort("NOT_STARTED"), levelOfEffort("IN_PROGRESS", { actualStart })];
    const complete = levelOfEffort("COMPLETED", { actualStart, actualFinish: "2027-01-04T16:00:00", remainingDuration: 0, totalFloat: null });
    const read = answersFromPrimaveraCloud([...open, complete]);
    assert.deepEqual(read, [
      { id: "L-NOT_STARTED", result: "level-of-effort", status: "not-started", ...dates, remainingHours: 8 },
      { id: "L-IN_PROGRESS", result: "level-of-effort", status: "in-progress", actualStart: "2027-01-04T08:00", ...dates, remainingHours: 8 },
      { id: "L-COMPLETED", result: "level-of-effort", status: "complete", actualStart: "2027-01-04T08:00", actualFinish: "2027-01-04T16:00", remainingHours: 0 },
    ]);
    assert.deepEqual(answersFrom(answersFile(read)), read);
    assert.throws(() => answersFromPrimaveraCloud([levelOfEffort("IN_PROGRESS")]), /actualStart/);
    assert.throws(() => answersFromPrimaveraCloud([levelOfEffort("NOT_STARTED", { totalFloat: null })]), /totalFloatHours/);
    assert.throws(() => answersFromPrimaveraCloud([levelOfEffort("NOT_STARTED", { remainingDuration: null })]), /remainingHours/);
    assert.throws(() => answersFromPrimaveraCloud([levelOfEffort("SUSPENDED")]), /L-SUSPENDED the status SUSPENDED/);
    assert.throws(() => answersFrom(JSON.stringify(read.map((answer) => ({ ...answer, freeFloatHours: 0 })))), /freeFloatHours/);
  });

  test("the saved file keeps only the compared values, and one with anything else, such as a project ID, is refused", () => {
    const file = answersFile(answers);
    assert.doesNotMatch(file, /project|1234567/);
    assert.equal(answersFile(answersFrom(file)), file);
    assert.throws(() => answersFrom(JSON.stringify(answers.map((answer) => ({ ...answer, projectId: 1234567 })))), /projectId/);
  });

  test("an activity with no float or critical flag, or answered twice, is refused", () => {
    assert.throws(() => answersFromPrimaveraCloud([row("A", { freeFloat: null })]), /freeFloatHours/);
    assert.throws(() => answersFromPrimaveraCloud([row("A", { activityStatus: "IN_PROGRESS", totalFloat: null })]), /totalFloatHours/);
    assert.throws(() => answersFromPrimaveraCloud([row("A", { critical: null })]), /critical/);
    assert.throws(() => answersFromPrimaveraCloud([row("A"), row("A")]), /answered twice/);
  });
});
