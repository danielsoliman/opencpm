import { test } from "node:test";
import assert from "node:assert/strict";
import { calculate } from "./helpers/calculate.ts";
import type { Schedule } from "../src/schema/schedule.ts";
import { writeProject } from "../src/writer/writeProject.ts";
import { scheduleOf, withBasics } from "./helpers/project.ts";

type DeepKeys<T> = T extends string | number | boolean | null | undefined
  ? never
  : T extends readonly (infer Item)[]
    ? DeepKeys<Item>
    : { [K in keyof T & string]: K | DeepKeys<T[K]> }[keyof T & string];

type ComputedField =
  | "calculated"
  | "result"
  | "earlyStart"
  | "earlyFinish"
  | "lateStart"
  | "lateFinish"
  | "finish"
  | "totalFloatHours"
  | "freeFloatHours"
  | "durations"
  | "plannedHours"
  | "remainingHours"
  | "actualHours"
  | "atCompletionHours"
  | "durationPercentComplete"
  | "drivenBy"
  | "startSetBy"
  | "finishSetBy"
  | "criticalPath";

type ComputedFieldsInSchedule = Extract<DeepKeys<Schedule>, ComputedField>;

test("Schedule has no computed field", () => {
  const none: [ComputedFieldsInSchedule] extends [never] ? true : false = true;
  const probe: Extract<"actualStart" | "earlyStart", DeepKeys<Schedule>> = "actualStart";
  assert.deepEqual([none, probe], [true, "actualStart"]);
});

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

test("calculate given a deep-frozen Schedule succeeds and leaves it unchanged, and writeProject is the same before and after", () => {
  const schedule = scheduleOf(
    withBasics({
      "activities.cpm": `M1 "Start" milestone start\n    progress complete 2027-02-01\n\nA "Pour" 2d\n    preds M1 FS\n    progress started 2027-02-24 remaining 1d\n\nB "Strip" 1d\n    preds A FS+1d\n    constraint finish-on-or-before 2027-03-12\n\nL "Crane" level-of-effort\n    preds A SS, B FF\n    progress started 2027-02-22\n`,
    }),
  );
  const before = structuredClone(schedule);
  const written = writeProject(schedule);
  const calculated = calculate(deepFreeze(schedule));
  assert.equal(calculated.calculated, true);
  assert.deepEqual(schedule, before);
  assert.deepEqual(writeProject(schedule), written);
});
