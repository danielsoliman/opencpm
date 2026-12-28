import { test } from "node:test";
import assert from "node:assert/strict";
import type { Activity } from "../src/schema/schedule.ts";
import type { LocalDateTime } from "../src/schema/time.ts";

type TaskProgress = Extract<Activity, { kind: "activity" }>["progress"];
type InProgress = Extract<TaskProgress, { status: "in-progress" }>;
type ToDate = Extract<InProgress, { remaining?: never }>;
type Typed = Extract<InProgress, { expectedFinish?: never }>;
type Milestone = Extract<Activity, { kind: "milestone" }>["progress"];
type NotStarted = { status: "not-started"; expectedFinish: LocalDateTime };
type Both = Pick<InProgress, "status" | "actualStart"> & Required<Pick<Typed, "remaining">> & Required<Pick<ToDate, "expectedFinish">>;
type Neither = Pick<InProgress, "status" | "actualStart">;

type Fits<Value, Type> = Value extends Type ? true : false;
type HasPlaceFor<Field extends string, Type> = Type extends unknown ? (Field extends keyof Type ? true : false) : never;

const fits = {
  aRemainingDuration: true satisfies Fits<Omit<Typed, "expectedFinish">, TaskProgress>,
  anExpectedFinish: true satisfies Fits<Omit<ToDate, "remaining">, TaskProgress>,
  both: false satisfies Fits<Both, TaskProgress>,
  oneBeforeItStarts: true satisfies Fits<NotStarted, TaskProgress>,
  oneOnAMilestoneToCome: true satisfies Fits<NotStarted, Milestone>,
  neither: false satisfies Fits<Neither, TaskProgress>,
};

const hasPlaceForOne = {
  complete: false satisfies HasPlaceFor<"expectedFinish", Extract<TaskProgress, { status: "complete" }>>,
  completeMilestone: false satisfies HasPlaceFor<"expectedFinish", Extract<Milestone, { status: "complete" }>>,
  levelOfEffort: false satisfies HasPlaceFor<"expectedFinish", Extract<Activity, { kind: "level-of-effort" }>["progress"]>,
};

test("AC 3: the types allow an activity in progress exactly one of remaining and expectedFinish, one that hasn't started and a milestone to come an expectedFinish, and nothing complete, and no level of effort, has a place for one", () => {
  assert.deepEqual(fits, { aRemainingDuration: true, anExpectedFinish: true, both: false, oneBeforeItStarts: true, oneOnAMilestoneToCome: true, neither: false });
  assert.deepEqual(hasPlaceForOne, { complete: false, completeMilestone: false, levelOfEffort: false });
});
