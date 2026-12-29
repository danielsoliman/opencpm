import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { rollups } from "../src/compiler/rollups.ts";
import { calculate } from "./helpers/calculate.ts";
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

describe("AC 60: WBS rollups on a three-level tree with a complete-only node and an empty node", () => {
  const schedule = scheduleOf(withBasics({ "activities.cpm": ACTIVITIES }));

  test("each node rolls up every activity below it; a field with nothing to roll up is left out", () => {
    assert.deepEqual(rollups(schedule, new Map(calculate(schedule).activities.map((result) => [result.id, result]))), [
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

describe("a WBS node with As Late As Possible activities", () => {
  test("rolls up their late dates, and the actual start of one that has started, though they have no early dates", () => {
    const { activities, wbs } = calculate(
      scheduleOf(
        withBasics({
          "activities.cpm": `A "Long" 10d

wbs LATE "Late"

X "Late as possible" 1d
    constraint as-late-as-possible

wbs BEGUN "Begun"

Y "Late as possible, started" 5d
    constraint as-late-as-possible
    progress started 2027-02-24 remaining 2d
`,
        }),
      ),
    );
    const lateDatesOf = (id: string) => {
      const result = activities.find((activity) => activity.id === id);
      assert.ok(result?.result === "late-only");
      return { lateStart: result.lateStart, lateFinish: result.lateFinish };
    };
    assert.deepEqual(wbs, [
      { path: ["BEGUN"], start: "2027-02-24T08:00", ...lateDatesOf("Y"), activities: 1 },
      { path: ["LATE"], ...lateDatesOf("X"), activities: 1 },
    ]);
  });
});

describe("AC 14: a WBS node with a level of effort", () => {
  const wbsWith = (crane: string) =>
    calculate(
      scheduleOf(
        withBasics({
          "activities.cpm": `wbs SITE "Site"\n\nwbs SITE.WORK "Work"\n\nA "Slab" 2d\n    constraint start-on-or-after 2027-03-08\n${crane}\nwbs OTHER "Other"\n\nD "Survey" 2d\n    progress complete 2027-02-15 2027-02-16\n\nB "First" 5d\n\nZ "Long" 20d\n    preds B FS\n`,
        }),
      ),
    ).wbs.filter(({ path }) => path[0] === "SITE");
  const rolledUp = (dates: { start: string; finish: string; lateStart: string; lateFinish: string }, activities: number) => [
    { path: ["SITE"], ...dates, activities },
    { path: ["SITE", "WORK"], ...dates, activities },
  ];
  const alone = { start: "2027-03-08T08:00", finish: "2027-03-09T16:00", lateStart: "2027-04-01T08:00", lateFinish: "2027-04-02T16:00" };

  test("one that starts earlier and finishes later than the other work widens it and its parents, early and late", () => {
    assert.deepEqual(wbsWith(""), rolledUp(alone, 1));
    const widened = { start: "2027-03-01T08:00", finish: "2027-04-02T16:00", lateStart: "2027-03-01T08:00", lateFinish: "2027-04-02T16:00" };
    assert.deepEqual(wbsWith(`\nL "Crane" level-of-effort\n    preds B SS, Z FF\n`), rolledUp(widened, 2));
  });

  test("its start is its actual start when it has one, and both actual dates when it's complete", () => {
    assert.deepEqual(wbsWith(`\nL "Crane" level-of-effort\n    preds D SS, A FF\n`), rolledUp({ ...alone, start: "2027-02-15T08:00", lateStart: "2027-02-15T08:00" }, 2));
    assert.deepEqual(wbsWith(`\nL "Crane" level-of-effort\n    preds D SS, D FF\n`), rolledUp({ ...alone, start: "2027-02-15T08:00" }, 2));
  });

  test("a typed start the calculation doesn't use doesn't count", () => {
    assert.deepEqual(wbsWith(`\nL "Crane" level-of-effort\n    preds A SS, A FF\n    progress started 2027-02-22\n`), rolledUp(alone, 2));
  });
});

describe("criterion 17: rollups come in display order", () => {
  const schedule = scheduleOf(
    withBasics({
      "a.cpm": `wbs SITE "Site" sort-order 20

wbs BLDG "Building" sort-order 10

B1 "Slab" 2d

wbs SITE.UTIL "Utilities"

U1 "Trench" 1d

wbs SITE.10 "Ten"

wbs SITE.2 "Two"
`,
    }),
  );

  test("depth first, numbered siblings by sort order, unnumbered siblings by code", () => {
    assert.deepEqual(rollups(schedule, "counts-only"), [
      { path: ["BLDG"], activities: 1 },
      { path: ["SITE"], activities: 1 },
      { path: ["SITE", "2"], activities: 0 },
      { path: ["SITE", "10"], activities: 0 },
      { path: ["SITE", "UTIL"], activities: 1 },
    ]);
  });

  test("calculate's wbs is the same order", () => {
    assert.deepEqual(
      calculate(schedule).wbs.map((rollup) => rollup.path),
      [["BLDG"], ["SITE"], ["SITE", "2"], ["SITE", "10"], ["SITE", "UTIL"]],
    );
  });
});
