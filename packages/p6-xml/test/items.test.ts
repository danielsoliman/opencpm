import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { activityCodeItem, activityCodeName, activityItem, calendarItem, codeValueItem, idText, partOf, projectItem, quoted, relationshipItem, wbsItem } from "../src/items.ts";
import type { P6ObjectId } from "../src/read.ts";

const TWELVE = "12" as P6ObjectId;
const none = undefined;

describe("each item goes by the first of its names the file has", () => {
  const names: Record<string, readonly (readonly [string, string])[]> = {
    "a project": [
      [projectItem({ id: "TOWER", name: "Tower" }), "Project TOWER"],
      [projectItem({ id: none, name: "Tower" }), 'Project "Tower"'],
      [projectItem({ id: none, name: none }), "The project"],
    ],
    "a calendar": [
      [calendarItem({ name: "5-Day Week", objectId: TWELVE }), 'Calendar "5-Day Week"'],
      [calendarItem({ name: none, objectId: TWELVE }), "Calendar with ObjectId 12"],
      [calendarItem({ name: none, objectId: none }), "A calendar with no name or ObjectId"],
      [partOf(calendarItem({ name: "5-Day Week", objectId: TWELVE }), "Monday"), 'Calendar "5-Day Week", Monday'],
    ],
    "a WBS": [
      [wbsItem({ codes: "E.1.R", name: "Level 3", code: "R", objectId: TWELVE }), "WBS E.1.R"],
      [wbsItem({ codes: none, name: "Level 3", code: "R", objectId: TWELVE }), 'WBS "Level 3"'],
      [wbsItem({ codes: none, name: none, code: "R", objectId: TWELVE }), 'WBS with code "R"'],
      [wbsItem({ codes: none, name: none, code: none, objectId: TWELVE }), "WBS with ObjectId 12"],
      [wbsItem({ codes: none, name: none, code: none, objectId: none }), "A WBS with no code, name or ObjectId"],
    ],
    "an activity code": [
      [activityCodeItem({ name: "TRADES", objectId: TWELVE }), 'Activity code "TRADES"'],
      [activityCodeItem({ name: none, objectId: TWELVE }), "Activity code with ObjectId 12"],
      [activityCodeItem({ name: none, objectId: none }), "An activity code with no name or ObjectId"],
      [activityCodeName({ name: "TRADES", objectId: TWELVE }), 'activity code "TRADES"'],
    ],
    "an activity code value": [
      [codeValueItem({ name: "TRADES", objectId: TWELVE }, { value: "N", objectId: TWELVE }), 'Activity code "TRADES", value "N"'],
      [codeValueItem({ name: "TRADES", objectId: TWELVE }, { value: none, objectId: TWELVE }), 'Activity code "TRADES", value with ObjectId 12'],
      [codeValueItem({ name: "TRADES", objectId: TWELVE }, { value: none, objectId: none }), 'Activity code "TRADES", a value with no code value or ObjectId'],
      [codeValueItem({ name: " ", objectId: TWELVE }, { value: "N", objectId: TWELVE }), 'Activity code with ObjectId 12, value "N"'],
      [codeValueItem(none, { value: "N", objectId: TWELVE }), 'Activity code value "N"'],
      [codeValueItem(none, { value: none, objectId: TWELVE }), "Activity code value with ObjectId 12"],
      [codeValueItem(none, { value: none, objectId: none }), "An activity code value with no code value or ObjectId"],
    ],
    "an activity": [
      [activityItem({ id: "A1010", name: "Pour slab", objectId: TWELVE }), "Activity A1010"],
      [activityItem({ id: none, name: "Pour slab", objectId: TWELVE }), 'Activity "Pour slab"'],
      [activityItem({ id: none, name: none, objectId: TWELVE }), "Activity with ObjectId 12"],
      [activityItem({ id: none, name: none, objectId: none }), "An activity with no Activity ID, name or ObjectId"],
    ],
    "a relationship": [
      [relationshipItem({ predecessor: "A1010", successor: "A1020" }), "Relationship A1010 to A1020"],
      [relationshipItem({ predecessor: "A 10", successor: "A1020" }), 'Relationship "A 10" to A1020'],
      [relationshipItem({ predecessor: none, successor: "A1020" }), "Relationship to A1020"],
      [relationshipItem({ predecessor: "A1010", successor: none }), "Relationship from A1010"],
      [relationshipItem({ predecessor: none, successor: none }), "A relationship"],
    ],
  };
  for (const [what, cases] of Object.entries(names)) {
    test(what, () => assert.deepEqual(cases.map(([item]) => item), cases.map(([, expected]) => expected)));
  }

  test("a name that's empty or only spaces counts as missing", () => {
    for (const name of ["", "  "]) {
      assert.equal(projectItem({ id: none, name }), "The project");
      assert.equal(calendarItem({ name, objectId: TWELVE }), "Calendar with ObjectId 12");
      assert.equal(wbsItem({ codes: none, name, code: none, objectId: TWELVE }), "WBS with ObjectId 12");
      assert.equal(activityCodeItem({ name, objectId: TWELVE }), "Activity code with ObjectId 12");
      assert.equal(activityItem({ id: none, name, objectId: TWELVE }), "Activity with ObjectId 12");
    }
  });
});

describe("quotes", () => {
  test("an ID, an ObjectId or a WBS's codes take quotes only when they hold something other than letters, digits, dot, underscore and hyphen", () => {
    assert.equal(idText("aZ.09_-"), "aZ.09_-");
    for (const id of ["A 10", "A#1", "Área", "E/1/R"]) assert.equal(idText(id), `"${id}"`);
    assert.equal(calendarItem({ name: none, objectId: "a b" as P6ObjectId }), 'Calendar with ObjectId "a b"');
    assert.equal(wbsItem({ codes: "E/1", name: none, code: none, objectId: none }), 'WBS "E/1"');
  });

  test("a line break shows as \\n and a double quote as \\\"", () => {
    assert.equal(quoted('Pour "A"\nslab'), String.raw`"Pour \"A\"\nslab"`);
  });
});

describe("text over 60 characters", () => {
  test("shows its first 60 and …, inside the quotes when it has them", () => {
    const sixty = "x".repeat(60);
    assert.equal(quoted(sixty), `"${sixty}"`);
    assert.equal(quoted(`${sixty}y`), `"${sixty}…"`);
    assert.equal(idText(sixty), sixty);
    assert.equal(idText(`${sixty}y`), `${sixty}…`);
  });

  test("takes its quotes from the full text, even when what needs them is cut off", () => {
    assert.equal(idText(`${"x".repeat(60)} y`), `"${"x".repeat(60)}…"`);
  });

  test("never shows half an emoji", () => {
    assert.equal(quoted(`${"x".repeat(59)}\u{1F3D7}y`), `"${"x".repeat(59)}…"`);
    assert.equal(quoted(`${"x".repeat(58)}\u{1F3D7}y`), `"${"x".repeat(58)}\u{1F3D7}…"`);
  });
});
