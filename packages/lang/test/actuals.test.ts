import { test } from "node:test";
import assert from "node:assert/strict";
import { actualsOf } from "../src/schema/actuals.ts";
import { scheduleOf, withBasics } from "./helpers/project.ts";

const ACTIVITIES = `A1 "Not started" 5d

A2 "Started" 5d
    progress started 2027-02-08 remaining 4h

A3 "Complete" 5d
    progress complete 2027-02-08 2027-02-10

M1 "Milestone to come" milestone start

M2 "Milestone reached" milestone finish
    progress complete 2027-02-08

L1 "Supervision to come" level-of-effort

L2 "Supervision started" level-of-effort
    progress started 2027-02-08

L3 "Supervision complete" level-of-effort
    progress complete 2027-02-08 2027-02-10
`;

test("actualsOf gives one answer for every activity type in every progress state", () => {
  const { activities } = scheduleOf(withBasics({ "activities.cpm": ACTIVITIES }));
  assert.deepEqual(Object.fromEntries(activities.map((activity) => [activity.id, actualsOf(activity)])), {
    A1: { status: "not-started" },
    A2: { status: "in-progress", start: "2027-02-08T08:00", remaining: 240, expectedFinish: undefined },
    A3: { status: "complete", start: "2027-02-08T08:00", finish: "2027-02-10T16:00" },
    M1: { status: "not-started" },
    M2: { status: "complete", start: "2027-02-08T16:00", finish: "2027-02-08T16:00" },
    L1: { status: "not-started" },
    L2: { status: "in-progress", start: "2027-02-08T08:00", remaining: undefined, expectedFinish: undefined },
    L3: { status: "complete", start: "2027-02-08T08:00", finish: "2027-02-10T16:00" },
  });
});
