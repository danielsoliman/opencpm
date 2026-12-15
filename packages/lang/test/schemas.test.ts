import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SCHEMAS_FOLDER, publishedSchemas } from "../scripts/generate-schemas.ts";
import { compiledSchema } from "../src/schema/compiled.ts";

for (const [name, generated] of Object.entries(publishedSchemas())) {
  test(`the committed ${name} is what the zod schema generates (run pnpm --filter @opencpm/lang generate)`, () => {
    assert.equal(readFileSync(join(SCHEMAS_FOLDER, name), "utf8"), generated);
  });
}

test("the schedule schema's calendar scope is global or project, project by default", () => {
  const schema = JSON.parse(readFileSync(join(SCHEMAS_FOLDER, "schedule.schema.json"), "utf8"));
  assert.deepEqual(schema.properties.calendars.items.properties.scope, { default: "project", type: "string", enum: ["global", "project"] });
});

const scheduled = {
  id: "A1",
  result: "scheduled",
  earlyStart: "2027-03-01T08:00",
  earlyFinish: "2027-03-05T16:00",
  lateStart: "2027-03-02T08:00",
  lateFinish: "2027-03-08T16:00",
  totalFloatMinutes: 480,
  freeFloatMinutes: -60,
  critical: false,
  drivenBy: [{ kind: "relationship", predecessor: "M1", type: "FS" }, { kind: "constraint" }, { kind: "data-date" }],
};

const compiled = (activities: unknown[], changes: Record<string, unknown> = {}) => ({
  format: "opencpm-compiled/0",
  opencpm: "0.1.0",
  calculated: true,
  project: { name: "Clinic", dataDate: "2027-03-01T00:00", finish: "2027-03-08T16:00" },
  activities,
  wbs: [{ path: ["SITE"], start: "2027-03-01T08:00", activities: 4 }],
  criticalPath: ["A1"],
  diagnostics: [{ code: "C0910", severity: "limitation", where: { path: "activities[3]" }, message: "Level of effort" }],
  ...changes,
});

test("compiledSchema accepts each activity result", () => {
  const result = compiledSchema.safeParse(
    compiled([
      scheduled,
      { id: "A2", result: "complete", actualStart: "2027-02-01T08:00", actualFinish: "2027-02-05T16:00" },
      { id: "A3", result: "late-only", lateStart: "2027-03-02T08:00", lateFinish: "2027-03-08T16:00" },
      { id: "L1", result: "not-calculated" },
    ]),
  );
  assert.deepEqual(result.error?.issues, undefined);
});

test("compiledSchema rejects early dates on a late-only result, and a scheduled result without float", () => {
  const { totalFloatMinutes: _dropped, ...withoutFloat } = scheduled;
  for (const bad of [
    { id: "A3", result: "late-only", earlyStart: "2027-03-01T08:00", lateStart: "2027-03-02T08:00", lateFinish: "2027-03-08T16:00" },
    withoutFloat,
  ]) {
    assert.equal(compiledSchema.safeParse(compiled([bad])).success, false);
  }
});

test("compiledSchema rejects another format and a mislabeled warning", () => {
  assert.equal(compiledSchema.safeParse(compiled([], { format: "opencpm-compiled/1" })).success, false);
  assert.equal(
    compiledSchema.safeParse(compiled([], { diagnostics: [{ code: "C0605", where: { path: "activities[0]" }, message: "No predecessors" }] })).success,
    false,
  );
});

test("compiledSchema requires the opencpm version as major.minor.patch", () => {
  const { opencpm: _dropped, ...withoutVersion } = compiled([]);
  assert.equal(compiledSchema.safeParse(compiled([], { opencpm: "latest" })).success, false);
  assert.equal(compiledSchema.safeParse(withoutVersion).success, false);
});

test("the compiled schema's JSON Schema requires opencpm", () => {
  const schema = JSON.parse(readFileSync(join(SCHEMAS_FOLDER, "compiled.schema.json"), "utf8"));
  assert.ok(schema.required.includes("opencpm"));
});
