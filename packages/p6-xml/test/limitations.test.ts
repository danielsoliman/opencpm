import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { isKept } from "../src/fields.ts";
import { limitationsMarkdown } from "../testkit/limitations.ts";
import { NOT_READ_GROUPS, summarizeNotRead, type NotReadGroup } from "../src/notReadIssues.ts";

describe("AC 73: the limitations page", () => {
  test("the never-read group carries a reason as its heading, and no issue", () => {
    assert.match(
      limitationsMarkdown([{ ProjectList: 1 }]),
      /\n### Dates and durations P6 calculates, and P6's internal IDs \(never read: P6 recalculates or replaces them\)\n/,
    );
    assert.doesNotMatch(readFileSync(new URL("../src/notReadIssues.ts", import.meta.url), "utf8"), /CPM-8\b/);
  });

  test("CPM-54 has no group: a calendar's Type is read, IsDefault is under CPM-72, and the hours, the personal flag and the parent calendar under CPM-80", () => {
    assert.doesNotMatch(readFileSync(new URL("../src/notReadIssues.ts", import.meta.url), "utf8"), /CPM-54\b/);
    assert.ok(isKept("Calendar/Type") && isKept("Project/Calendar/Type"));
    const elementsOf = (issue: string) => NOT_READ_GROUPS.find((group) => group.issue === issue)?.elements;
    assert.deepEqual(elementsOf("CPM-72"), ["Calendar/IsDefault", "Project/Calendar/IsDefault"]);
    assert.deepEqual(
      elementsOf("CPM-80"),
      ["Calendar/", "Project/Calendar/"].flatMap((prefix) =>
        ["BaseCalendarObjectId", "HoursPerMonth", "HoursPerWeek", "HoursPerYear", "IsPersonal"].map((field) => `${prefix}${field}`),
      ),
    );
  });

  test("CPM-130 groups the baselines inside an export", () => {
    const { groups, unnamed } = summarizeNotRead({ BaselineProject: 20, "Project/CurrentBaselineProjectObjectId": 1 });
    assert.deepEqual(unnamed, []);
    assert.deepEqual(groups.map(({ group, fields }) => [group.issue, group.what, fields]), [["CPM-130", "Baselines", 21]]);
  });

  test("a calendar's ProjectObjectId, empty on P6 Professional's Global calendars, is never read at the top level or inside the project", () => {
    const { groups, unnamed } = summarizeNotRead({ "Calendar/ProjectObjectId": 5, "Project/Calendar/ProjectObjectId": 2 });
    assert.deepEqual(unnamed, []);
    assert.deepEqual(groups.map(({ group, fields }) => [group.reason, fields]), [["never read: P6 recalculates or replaces them", 7]]);
  });

  test("a group has an issue or a reason, never both and never neither", () => {
    type IsGroup<T> = T extends NotReadGroup ? true : false;
    const issue: IsGroup<{ issue: "CPM-1"; what: ""; elements: [] }> = true;
    const reason: IsGroup<{ reason: ""; what: ""; elements: [] }> = true;
    const both: IsGroup<{ issue: "CPM-1"; reason: ""; what: ""; elements: [] }> = false;
    const neither: IsGroup<{ what: ""; elements: [] }> = false;
    assert.deepEqual([issue, reason, both, neither], [true, true, false, false]);
  });

  test("a not-read element with no CPM issue stops the generator, naming it", () => {
    assert.throws(() => limitationsMarkdown([{ "Project/Activity/NoSuchElement": 3 }]), /Project\/Activity\/NoSuchElement/);
  });

  test("each element has one issue, and none is an element the reader reads", () => {
    const elements = NOT_READ_GROUPS.flatMap((group) => group.elements);
    assert.deepEqual(elements.filter((element, i) => elements.indexOf(element) !== i), []);
    assert.deepEqual(elements.filter(isKept), []);
  });
});

describe("the import report's grouping", () => {
  test("one count per group in the groups' order, then the fields no group names, sorted", () => {
    const report = Object.fromEntries([...NOT_READ_GROUPS.map((group, i) => [group.elements[0]!, i + 1]), ["Zeta/Unknown", 4], ["Alpha/Unknown", 2]]);
    const { groups, unnamed } = summarizeNotRead(report);
    assert.deepEqual(
      groups.map(({ group, fields }) => [group.what, fields]),
      NOT_READ_GROUPS.map((group, i) => [group.what, i + 1]),
    );
    assert.deepEqual(unnamed, [
      { path: "Alpha/Unknown", fields: 2 },
      { path: "Zeta/Unknown", fields: 4 },
    ]);
  });

  test("a group's count adds up its fields, and a group with none is left out", () => {
    const [first, second] = NOT_READ_GROUPS;
    const { groups } = summarizeNotRead({ [first!.elements[0]!]: 3, [first!.elements[1]!]: 5 });
    assert.deepEqual(
      groups.map(({ group, fields }) => [group.what, fields]),
      [[first!.what, 8]],
    );
    assert.ok(!groups.some(({ group }) => group === second));
  });
});
