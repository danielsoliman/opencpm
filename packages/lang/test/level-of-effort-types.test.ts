import { test } from "node:test";
import assert from "node:assert/strict";
import type { Activity, Constraint, ScheduleInput } from "../src/schema/schedule.ts";

type ActivityInput = ScheduleInput["activities"][number];
type LevelOfEffort<Of extends { kind: string }> = Extract<Of, { kind: "level-of-effort" }>;
type Constrained<Of extends { kind: string }, Kind extends Constraint["kind"]> = Omit<LevelOfEffort<Of>, "constraint"> & { constraint: Constraint & { kind: Kind } };

type Fits<Value, Type> = Value extends Type ? true : false;
type FittingKinds<Of extends { kind: string }> = { [Kind in Constraint["kind"]]: Constrained<Of, Kind> extends Of ? Kind : never }[Constraint["kind"]];

const fits = {
  aLevelOfEffort: true satisfies Fits<Omit<LevelOfEffort<Activity>, "constraint">, Activity>,
  aLevelOfEffortInData: true satisfies Fits<Omit<LevelOfEffort<ActivityInput>, "constraint">, ActivityInput>,
  aConstraintOnOne: false satisfies [FittingKinds<Activity>] extends [never] ? false : true,
  aConstraintOnOneInData: false satisfies [FittingKinds<ActivityInput>] extends [never] ? false : true,
  aConstraintOnAnActivity: true satisfies Fits<Extract<Activity, { kind: "activity" }> & { constraint: Constraint }, Activity>,
};

test("AC 1: the types have no constraint that fits on a level of effort", () => {
  assert.deepEqual(fits, { aLevelOfEffort: true, aLevelOfEffortInData: true, aConstraintOnOne: false, aConstraintOnOneInData: false, aConstraintOnAnActivity: true });
});
