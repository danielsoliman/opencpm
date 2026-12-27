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

const nameOf = (place: ReadPath) => P6_NAMES[place.replace("Project/ScheduleOptions/", "Project/").replace(/^Project\/(?=(?:Calendar|ActivityCodeType|ActivityCode)\/)/, "") as P6Field];

const SWITCHED = (Object.keys(READ_FIELDS) as ReadPath[]).filter(
  (place) => (/^Project\/(?:ScheduleOptions\/)?[^/]+$/.test(place) && place !== "Project/WBSObjectId") ||
    (/^(?:Project\/)?Calendar\//.test(place) && !place.endsWith("Calendar/ObjectId")) ||
    (place.startsWith("Project/WBS/") && place !== "Project/WBS/ObjectId"),
);

const wordFor = (place: ReadPath, how: string) => (place.endsWith("HolidayOrException/Date") && how === "left out" ? "an exception has no date" : nameOf(place));

const placeOf = (root: XmlElement, at: readonly number[], how: string) => {
  const place = placeIn(root, at);
  return how === "left out" ? place.replace("ScheduleOptions.", "") : place;
};

const ITEM = /^(?:Project |The project: |Calendar |WBS )/;
const PROGRAMMERS_WORDS = /\[\d+\]|[<>]|expected|Invalid|must match|undefined|NaN/;

describe("every break that stops an import gives one message, about the item that holds it, at its place in the file", () => {
  for (const place of SWITCHED) {
    const refused = BREAKS.filter((_, i) => OUTCOMES[place][i] !== "loads");
    if (refused.length === 0) continue;
    test(place, () => {
      const { root, at } = firstFileWith(place);
      for (const { how, value } of refused) {
        const { diagnostics } = importP6Xml(printed(withValueAt(root, at, value)));
        const [only] = diagnostics;
        assert.ok(only && diagnostics.length === 1, `${how}: ${diagnostics.length} messages`);
        assert.deepEqual(only.where, { path: placeOf(root, at, how) }, how);
        assert.match(only.message, ITEM, how);
        assert.doesNotMatch(only.message, PROGRAMMERS_WORDS, how);
        assert.ok(only.message.includes(wordFor(place, how)), `${how}: ${only.message}`);
      }
    });
  }
});
