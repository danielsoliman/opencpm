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

const fieldAt = (place: ReadPath) => place.replace("Project/ScheduleOptions/", "Project/").replace(/^Project\/(?=(?:Calendar|ActivityCodeType|ActivityCode)\/)/, "") as P6Field;

const SWITCHED = (Object.keys(READ_FIELDS) as ReadPath[]).filter(
  (place) =>
    (/^Project\/(?:ScheduleOptions\/)?[^/]+$/.test(place) && place !== "Project/WBSObjectId") ||
    (/^(?:Project\/)?Calendar\//.test(place) && !place.endsWith("Calendar/ObjectId")) ||
    (place.startsWith("Project/WBS/") && place !== "Project/WBS/ObjectId") ||
    /^(?:Project\/)?ActivityCodeType\//.test(place) ||
    (/^(?:Project\/)?ActivityCode\//.test(place) && !place.endsWith("ActivityCode/ObjectId")) ||
    (/^Project\/Activity\/[^/]+$/.test(place) && !/ObjectId$|Constraint/.test(place)),
);

type ShownAt = { readonly place: string; readonly field: P6Field };

const A_CHANGED_OBJECT_ID_SHOWS_UP_AT: Partial<Record<P6Field, ShownAt>> = {
  "ActivityCodeType/ObjectId": { place: "ActivityCode[0].CodeTypeObjectId", field: "ActivityCode/CodeTypeObjectId" },
};

const SAID_WITHOUT_THE_NAME: Partial<Record<P6Field, string>> = {
  "Calendar/HolidayOrExceptions/HolidayOrException/Date": "an exception has no date",
  "ActivityCode/CodeValue": "characters, and this activity code allows 5",
  "ActivityCode/ParentObjectId": "it sits under another value",
};

function shownAt(root: XmlElement, at: readonly number[], place: ReadPath, how: string): ShownAt {
  const field = fieldAt(place);
  const elsewhere = how === "left out" ? undefined : A_CHANGED_OBJECT_ID_SHOWS_UP_AT[field];
  if (elsewhere) return { ...elsewhere, place: `${/^Project\/(?!WBS|Activity\/|Relationship)/.test(place) ? "Project." : ""}${elsewhere.place}` };
  const found = placeIn(root, at);
  return { place: how === "left out" ? found.replace("ScheduleOptions.", "") : found, field };
}

const ITEM = /^(?:Project |The project: |Calendar |WBS |Activity )/;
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
        const shown = shownAt(root, at, place, how);
        assert.deepEqual(only.where, { path: shown.place }, how);
        assert.match(only.message, ITEM, how);
        assert.doesNotMatch(only.message, PROGRAMMERS_WORDS, how);
        assert.ok([P6_NAMES[shown.field], SAID_WITHOUT_THE_NAME[shown.field]].some((words) => words !== undefined && only.message.includes(words)), `${how}: ${only.message}`);
      }
    });
  }
});
