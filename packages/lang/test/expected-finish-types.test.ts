import { test } from "node:test";
import assert from "node:assert/strict";
import type { Activity } from "../src/schema/schedule.ts";

type TaskProgress = Extract<Activity, { kind: "activity" }>["progress"];
type InProgress = Extract<TaskProgress, { status: "in-progress" }>;
type ToDate = Extract<InProgress, { remaining?: never }>;
type Typed = Extract<InProgress, { expectedFinish?: never }>;
type Both = Pick<InProgress, "status" | "actualStart"> & Required<Pick<Typed, "remaining">> & Required<Pick<ToDate, "expectedFinish">>;
type Neither = Pick<InProgress, "status" | "actualStart">;

type Fits<Value, Type> = Value extends Type ? true : false;
type HasPlaceFor<Field extends string, Type> = Type extends unknown ? (Field extends keyof Type ? true : false) : never;

const fits = {
  aRemainingDuration: true satisfies Fits<Omit<Typed, "expectedFinish">, TaskProgress>,
  anExpectedFinish: true satisfies Fits<Omit<ToDate, "remaining">, TaskProgress>,
  both: false satisfies Fits<Both, TaskProgress>,
  neither: false satisfies Fits<Neither, TaskProgress>,
};

const hasPlaceForOne = {
  complete: false satisfies HasPlaceFor<"expectedFinish", Extract<TaskProgress, { status: "complete" }>>,
  levelOfEffort: false satisfies HasPlaceFor<"expectedFinish", Extract<Activity, { kind: "level-of-effort" }>["progress"]>,
};

test("AC 3: the types allow an activity in progress exactly one of remaining and expectedFinish, and nothing complete, and no level of effort, has a place for one", () => {
  assert.deepEqual(fits, { aRemainingDuration: true, anExpectedFinish: true, both: false, neither: false });
  assert.deepEqual(hasPlaceForOne, { complete: false, levelOfEffort: false });
});
