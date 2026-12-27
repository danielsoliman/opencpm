import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { P6_NAMES, READ_FIELDS, type P6Field, type ReadPath } from "../src/fields.ts";
import { importP6Xml, type XmlElement } from "../src/read.ts";
import { BREAKS, firstFileWith, OUTCOMES, printed, withValueAt } from "./brokenFields.ts";

const LISTED = new Set(["Calendar", "ActivityCodeType", "ActivityCode", "WBS", "Activity", "Relationship", "StandardWorkHours", "HolidayOrException", "WorkTime"]);

function placeIn(root: XmlElement, positions: readonly number[]): string {
  let element = root;
  const steps = positions.map((position) => {
    const child = element.children[position]!;
    const isListed = LISTED.has(child.name) || (element.name === "Activity" && child.name === "Code");
    const before = element.children.slice(0, position).filter(({ name }) => name === child.name).length;
    element = child;
    return isListed ? `${child.name}[${before}]` : child.name;
  });
  return steps.join(".");
}

const fieldAt = (place: string) =>
  place
    .replaceAll(/\[\d+\]/g, "")
    .replaceAll(".", "/")
    .replace("Project/ScheduleOptions/", "Project/")
    .replace(/^Project\/(?=(?:Calendar|ActivityCodeType|ActivityCode)\/)/, "") as P6Field;

const A_CHANGED_OBJECT_ID_SHOWS_UP_AT: Partial<Record<ReadPath, string>> = {
  "Project/WBSObjectId": "Project.Activity[1].WBSObjectId",
  "Project/WBS/ObjectId": "Project.Activity[0].WBSObjectId",
  "Project/Activity/ObjectId": "Project.Relationship[0].PredecessorActivityObjectId",
  "Calendar/ObjectId": "Project.Activity[0].CalendarObjectId",
  "Project/Calendar/ObjectId": "Project.Activity[1].CalendarObjectId",
  "ActivityCodeType/ObjectId": "ActivityCode[0].CodeTypeObjectId",
  "Project/ActivityCodeType/ObjectId": "Project.ActivityCode[0].CodeTypeObjectId",
  "ActivityCode/ObjectId": "Project.Activity[0].Code[0].ValueObjectId",
  "Project/ActivityCode/ObjectId": "Project.Activity[0].Code[1].ValueObjectId",
};

const SAID_WITHOUT_THE_NAME: Partial<Record<P6Field, readonly string[]>> = {
  "Calendar/HolidayOrExceptions/HolidayOrException/Date": ["an exception has no date"],
  "ActivityCode/CodeValue": ["characters, and this activity code allows 5"],
  "ActivityCode/ParentObjectId": ["it sits under another value"],
  "Project/Activity/PrimaryConstraintDate": ["its constraint, Start On or After, has no date"],
  "Project/Relationship/Type": ["OpenCPM doesn't know the type"],
  "Project/Activity/Code/ValueObjectId": ["one of its activity codes names no value", "its value for activity code"],
};

function shownAt(root: XmlElement, at: readonly number[], place: ReadPath, how: string): string {
  const itself = placeIn(root, at);
  const elsewhere = A_CHANGED_OBJECT_ID_SHOWS_UP_AT[place];
  if (how !== "left out") return elsewhere ?? itself;
  return place === "Project/WBSObjectId" && elsewhere !== undefined ? elsewhere : itself.replace("ScheduleOptions.", "");
}

const ITEM = /^(?:Project |The project: |Calendar |WBS |Activity |Relationship )/;
const PROGRAMMERS_WORDS = /\[\d+\]|[<>]|expected|Invalid|must match|undefined|NaN/;

describe("every break that stops an import gives one message, about the item that holds it, at its place in the file", () => {
  for (const place of Object.keys(READ_FIELDS) as ReadPath[]) {
    const refused = BREAKS.filter((_, i) => OUTCOMES[place][i] !== "loads");
    if (refused.length === 0) continue;
    test(place, () => {
      const { root, at } = firstFileWith(place);
      for (const { how, value } of refused) {
        const { diagnostics } = importP6Xml(printed(withValueAt(root, at, value)));
        const [only] = diagnostics;
        assert.ok(only && diagnostics.length === 1, `${how}: ${diagnostics.length} messages`);
        const shown = shownAt(root, at, place, how);
        assert.deepEqual(only.where, { path: shown }, how);
        assert.match(only.message, ITEM, how);
        assert.doesNotMatch(only.message, PROGRAMMERS_WORDS, how);
        const words = [P6_NAMES[fieldAt(shown)], ...(SAID_WITHOUT_THE_NAME[fieldAt(shown)] ?? [])];
        assert.ok(words.some((word) => only.message.includes(word)), `${how}: ${only.message}`);
      }
    });
  }
});
