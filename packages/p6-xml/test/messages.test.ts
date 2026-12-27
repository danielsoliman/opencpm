import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { importP6Xml } from "../src/read.ts";
import { MESSAGES } from "./messages.ts";
import { activity, element, p6, wbs } from "./p6File.ts";

const placesAndMessages = (xml: string) => importP6Xml(xml).diagnostics.map(({ where, message }) => [where, message]);

describe("each problem that stops an import, in the spec's words, with its code and its place in the file", () => {
  for (const [problem, { xml, code, place, message }] of Object.entries(MESSAGES)) {
    test(problem, () => assert.deepEqual(importP6Xml(xml), { diagnostics: [{ code, where: { path: place }, message }] }));
  }
});

describe("several of one problem", () => {
  test("three WBS with one code: the second and the third each get a message against the first", () => {
    const inside = wbs("101", "R", "Area 1") + wbs("102", "R", "Area 2") + wbs("103", "R", "Area 3") + activity("A1000", { WBSObjectId: "101" });
    assert.deepEqual(placesAndMessages(p6({ inside })), [
      [{ path: "Project.WBS[1].Code" }, 'WBS R: two WBS side by side have this code, "Area 1" and "Area 2"'],
      [{ path: "Project.WBS[2].Code" }, 'WBS R: two WBS side by side have this code, "Area 1" and "Area 3"'],
    ]);
  });

  test("three activity codes with one name, and three values alike: each later one gets a message against the first", () => {
    const codeType = (objectId: string, name: string, scope: string) => element("ActivityCodeType", { ObjectId: objectId, Name: name, Scope: scope });
    const value = (objectId: string, description: string) => element("ActivityCode", { ObjectId: objectId, CodeTypeObjectId: "71", CodeValue: "N", Description: description });
    const codes = codeType("71", "TRADES", "Global") + codeType("72", "TRADES", "EPS") + codeType("73", "TRADES", "Project") + value("710", "North") + value("711", "Nord") + value("712", "Norte");
    assert.deepEqual(placesAndMessages(p6({ codes })), [
      [{ path: "ActivityCodeType[1].Name" }, 'Activity code "TRADES": two activity codes have this name, one Global and one EPS'],
      [{ path: "ActivityCodeType[2].Name" }, 'Activity code "TRADES": two activity codes have this name, one Global and one Project'],
      [{ path: "ActivityCode[1].CodeValue" }, 'Activity code "TRADES", value "N": two values of this activity code are the same, "North" and "Nord"'],
      [{ path: "ActivityCode[2].CodeValue" }, 'Activity code "TRADES", value "N": two values of this activity code are the same, "North" and "Norte"'],
    ]);
  });
});
