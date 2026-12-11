import { test } from "node:test";
import assert from "node:assert/strict";
import type { Schedule } from "../src/schema/schedule.ts";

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
  | "totalFloatMinutes"
  | "freeFloatMinutes"
  | "drivenBy"
  | "criticalPath";

type ComputedFieldsInSchedule = Extract<DeepKeys<Schedule>, ComputedField>;

test("Schedule has no computed field", () => {
  const none: [ComputedFieldsInSchedule] extends [never] ? true : false = true;
  const probe: Extract<"actualStart" | "earlyStart", DeepKeys<Schedule>> = "actualStart";
  assert.deepEqual([none, probe], [true, "actualStart"]);
});
