import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SCHEMAS_FOLDER, publishedSchemas } from "../scripts/generate-schemas.ts";
import { calculatedSchema } from "../src/schema/calculated.ts";

for (const [name, generated] of Object.entries(publishedSchemas())) {
  test(`the committed ${name} is what the zod schema generates (run pnpm --filter @opencpm/lang generate)`, () => {
    assert.equal(readFileSync(join(SCHEMAS_FOLDER, name), "utf8"), generated);
  });
}

test("the schedule schema's calendar scope is global or project, project by default", () => {
  const schema = JSON.parse(readFileSync(join(SCHEMAS_FOLDER, "schedule.schema.json"), "utf8"));
  assert.deepEqual(schema.properties.calendars.items.properties.scope, { default: "project", type: "string", enum: ["global", "project"] });
});

const durations = { plannedHours: 40, remainingHours: 24, actualHours: 16, atCompletionHours: 40, durationPercentComplete: 40 };

const scheduled = {
  id: "A1",
  result: "scheduled",
  earlyStart: "2027-03-01T08:00",
  earlyFinish: "2027-03-05T16:00",
  lateStart: "2027-03-02T08:00",
  lateFinish: "2027-03-08T16:00",
  totalFloatHours: 8,
  freeFloatHours: -1,
  critical: false,
  durations,
  drivenBy: [{ kind: "relationship", predecessor: "M1", type: "FS" }, { kind: "constraint" }, { kind: "data-date" }],
};

const linked = { activity: "A1", type: "SS" };
const levelOfEffort = { result: "level-of-effort", durations: { remainingHours: 8, actualHours: 0, atCompletionHours: 8 } };
const openLevelOfEffort = {
  ...levelOfEffort,
  id: "L2",
  status: "not-started",
  earlyStart: "2027-03-01T08:00",
  earlyFinish: "2027-03-05T16:00",
  lateStart: "2027-03-02T08:00",
  lateFinish: "2027-03-08T16:00",
  totalFloatHours: 8,
  startSetBy: [{ kind: "predecessor", ...linked }, { kind: "successor", ...linked }],
  finishSetBy: [{ kind: "own-start" }],
};
const completeLevelOfEffort = {
  ...levelOfEffort,
  id: "L4",
  status: "complete",
  actualStart: "2027-02-01T08:00",
  actualFinish: "2027-02-05T16:00",
  startSetBy: [{ kind: "typed" }],
  finishSetBy: [{ kind: "typed" }],
};

const calculated = (activities: unknown[], changes: Record<string, unknown> = {}) => ({
  format: "opencpm-calculated/0",
  opencpm: "0.1.0",
  calculated: true,
  project: { name: "Clinic", dataDate: "2027-03-01T00:00", finish: "2027-03-08T16:00" },
  activities,
  wbs: [{ path: ["SITE"], start: "2027-03-01T08:00", activities: 4 }],
  codes: [{ name: "Phase", values: [{ value: "Site", description: "Sitework", color: "9999FF" }, { value: "Bldg", description: "" }] }],
  criticalPath: ["A1"],
  diagnostics: [{ code: "C0911", severity: "limitation", where: { path: "activities[3]" }, message: "As Late As Possible" }],
  ...changes,
});

test("calculatedSchema accepts each activity result", () => {
  const result = calculatedSchema.safeParse(
    calculated([
      scheduled,
      { id: "A2", result: "complete", actualStart: "2027-02-01T08:00", actualFinish: "2027-02-05T16:00", durations },
      openLevelOfEffort,
      { ...openLevelOfEffort, id: "L3", status: "in-progress", actualStart: "2027-02-01T08:00" },
      completeLevelOfEffort,
      { id: "A3", result: "late-only", lateStart: "2027-03-02T08:00", lateFinish: "2027-03-08T16:00", durations },
      { id: "L1", result: "not-calculated" },
    ]),
  );
  assert.deepEqual(result.error?.issues, undefined);
});

test("calculatedSchema rejects early dates on a late-only result, a scheduled result without float, and either without durations", () => {
  const { totalFloatHours: _float, ...withoutFloat } = scheduled;
  const { durations: _durations, ...withoutDurations } = scheduled;
  const lateOnly = { id: "A3", result: "late-only", lateStart: "2027-03-02T08:00", lateFinish: "2027-03-08T16:00" };
  for (const bad of [
    { ...lateOnly, durations, earlyStart: "2027-03-01T08:00" },
    lateOnly,
    withoutFloat,
    withoutDurations,
  ]) {
    assert.equal(calculatedSchema.safeParse(calculated([bad])).success, false);
  }
});

test("AC 13: calculatedSchema holds a level of effort to the fields its status has", () => {
  const { totalFloatHours: _float, ...withoutFloat } = openLevelOfEffort;
  const { startSetBy: _setBy, ...withoutSetBy } = openLevelOfEffort;
  for (const bad of [
    withoutFloat,
    withoutSetBy,
    { ...openLevelOfEffort, startSetBy: [] },
    { ...openLevelOfEffort, finishSetBy: [{ kind: "data-date" }] },
    { ...openLevelOfEffort, startSetBy: [{ kind: "own-start" }] },
    { ...openLevelOfEffort, startSetBy: [{ kind: "predecessor", activity: "A1" }] },
    { ...openLevelOfEffort, critical: false },
    { ...openLevelOfEffort, freeFloatHours: 0 },
    { ...openLevelOfEffort, actualStart: "2027-02-01T08:00" },
    { ...openLevelOfEffort, status: "in-progress" },
    { ...openLevelOfEffort, durations },
    { ...completeLevelOfEffort, earlyStart: "2027-03-01T08:00" },
    { ...completeLevelOfEffort, totalFloatHours: 0 },
    { id: "A2", result: "complete", actualStart: "2027-02-01T08:00", actualFinish: "2027-02-05T16:00" },
  ]) {
    assert.equal(calculatedSchema.safeParse(calculated([bad])).success, false, JSON.stringify(bad));
  }
});

test("calculatedSchema rejects another format and a mislabeled warning", () => {
  assert.equal(calculatedSchema.safeParse(calculated([], { format: "opencpm-calculated/1" })).success, false);
  assert.equal(
    calculatedSchema.safeParse(calculated([], { diagnostics: [{ code: "C0605", where: { path: "activities[0]" }, message: "No predecessors" }] })).success,
    false,
  );
});

test("calculatedSchema requires the opencpm version as major.minor.patch", () => {
  const { opencpm: _dropped, ...withoutVersion } = calculated([]);
  assert.equal(calculatedSchema.safeParse(calculated([], { opencpm: "latest" })).success, false);
  assert.equal(calculatedSchema.safeParse(withoutVersion).success, false);
});

test("the calculated schema's JSON Schema requires opencpm", () => {
  const schema = JSON.parse(readFileSync(join(SCHEMAS_FOLDER, "calculated.schema.json"), "utf8"));
  assert.ok(schema.required.includes("opencpm"));
});
