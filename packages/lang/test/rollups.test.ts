import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { rollups } from "../src/compiler/rollups.ts";
import type { ActivityResult } from "../src/schema/compiled.ts";
import type { ActivityId } from "../src/schema/ids.ts";
import { passesWithPins } from "../src/testing.ts";
import { scheduleOf, withBasics } from "./helpers/project.ts";

const ACTIVITIES = `R1 "At the root" 1d

wbs SITE "Site"

S1 "Mobilize" 1d

wbs SITE.UTIL "Utilities"

U1 "Trench" 2d
    preds S1 FS

wbs SITE.UTIL.WATER "Water"

W1 "Water line" 3d
    preds U1 FS

I1 "Started" 3d
    progress started 2027-02-24 remaining 1d

wbs SITE.DONE "Done"

D1 "Survey" 2d
    progress complete 2027-02-15 2027-02-16

wbs SITE.EMPTY "Empty"
`;

function resultsOf(schedule: ReturnType<typeof scheduleOf>): Map<ActivityId, ActivityResult> {
  const { activities } = passesWithPins(schedule, new Map());
  return new Map(
    schedule.activities.map((activity): [ActivityId, ActivityResult] => {
      const dates = activities.get(activity.id);
      if (activity.progress.status === "complete" && "actualFinish" in activity.progress) {
        return [activity.id, { id: activity.id, result: "complete", actualStart: activity.progress.actualStart, actualFinish: activity.progress.actualFinish }];
      }
      assert.ok(dates, activity.id);
      return [activity.id, { id: activity.id, result: "scheduled", ...dates, totalFloatMinutes: 0, freeFloatMinutes: 0, drivenBy: [] }];
    }),
  );
}

describe("AC 60: WBS rollups on a three-level tree with a complete-only node and an empty node", () => {
  const schedule = scheduleOf(withBasics({ "activities.batten": ACTIVITIES }));

  test("each node rolls up every activity below it; a field with nothing to roll up is left out", () => {
    assert.deepEqual(rollups(schedule, resultsOf(schedule)), [
      { path: ["SITE"], start: "2027-02-15T08:00", finish: "2027-03-08T16:00", lateStart: "2027-03-01T08:00", lateFinish: "2027-03-08T16:00", activities: 5 },
      { path: ["SITE", "DONE"], start: "2027-02-15T08:00", finish: "2027-02-16T16:00", activities: 1 },
      { path: ["SITE", "EMPTY"], activities: 0 },
      { path: ["SITE", "UTIL"], start: "2027-02-24T08:00", finish: "2027-03-08T16:00", lateStart: "2027-03-02T08:00", lateFinish: "2027-03-08T16:00", activities: 3 },
      { path: ["SITE", "UTIL", "WATER"], start: "2027-02-24T08:00", finish: "2027-03-08T16:00", lateStart: "2027-03-04T08:00", lateFinish: "2027-03-08T16:00", activities: 2 },
    ]);
  });

  test("counts only, when nothing is calculated", () => {
    assert.deepEqual(rollups(schedule, "counts-only"), [
      { path: ["SITE"], activities: 5 },
      { path: ["SITE", "DONE"], activities: 1 },
      { path: ["SITE", "EMPTY"], activities: 0 },
      { path: ["SITE", "UTIL"], activities: 3 },
      { path: ["SITE", "UTIL", "WATER"], activities: 2 },
    ]);
  });
});
