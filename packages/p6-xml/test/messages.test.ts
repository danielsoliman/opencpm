import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { importP6Xml } from "../src/read.ts";
import { MESSAGES } from "./messages.ts";
import { activity, calendar, element, p6, wbs, workTime, type Fields } from "./p6File.ts";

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

test("a missing Hours per Day is still the one problem reported after 140,000 bad work period times", () => {
  const calendars = calendar("5", "5-Day Week").replace(workTime("08:00:00", "15:59:00"), workTime("08:15:00", "16:30:00").repeat(70_000)).replace("<HoursPerDay>8.0</HoursPerDay>", "");
  assert.deepEqual(placesAndMessages(p6({ calendars })), [[{ path: "Calendar[0].HoursPerDay" }, 'Calendar "5-Day Week": it has no Hours per Day']]);
});

test("140,000 WBS with a . in the code are all listed", () => {
  const inside = Array.from({ length: 140_000 }, (_, i) => wbs(String(100 + i), `A.${i}`, "Area")).join("");
  assert.equal(importP6Xml(p6({ inside })).diagnostics.length, 140_000);
});

test("140,000 WBS whose code is too long are all listed", () => {
  const inside = Array.from({ length: 140_000 }, (_, i) => wbs(String(100 + i), String(i).padStart(41, "0"), "Area")).join("");
  assert.equal(importP6Xml(p6({ inside })).diagnostics.length, 140_000);
});

const SITE = wbs("100", "SITE", "Sitework");
const messagesFrom = (xml: string) => importP6Xml(xml).diagnostics.map(({ message }) => message);

const MANDATORY_START = "Activity A1: Mandatory Start isn't in OpenCPM yet (CPM-22)";
const mandatoryStart = activity("A1", { PrimaryConstraintType: "Mandatory Start" });
const badDuration = activity("A2", { PlannedDuration: "five" });
const BAD_DURATION = 'Activity A2: Planned Duration "five" isn\'t a number';

describe("which problems are reported together", () => {
  test("two activities with bad IDs, each named", () => {
    assert.deepEqual(messagesFrom(p6({ inside: SITE + activity("A 10") + activity("A 20") })), [`Activity "A 10": an Activity ID can't have a space`, `Activity "A 20": an Activity ID can't have a space`]);
  });

  test("a mandatory constraint without the bad duration or the missing Data Date beside it", () => {
    assert.deepEqual(messagesFrom(p6({ inside: SITE + mandatoryStart + badDuration })), [MANDATORY_START]);
    assert.deepEqual(messagesFrom(p6({ project: { DataDate: undefined }, inside: SITE + mandatoryStart })), [MANDATORY_START]);
  });

  test("a bad Hours per Day and a bad duration, the calendar first", () => {
    const calendars = calendar("5", "5-Day Week", { hoursPerDay: "0.5" });
    assert.deepEqual(messagesFrom(p6({ calendars, inside: SITE + badDuration })), ['Calendar "5-Day Week": Hours per Day "0.5" has to be from 1 to 24, in steps of 0.5', BAD_DURATION]);
  });

  test("a missing Data Date without the bad duration beside it", () => {
    assert.deepEqual(messagesFrom(p6({ project: { DataDate: undefined }, inside: SITE + badDuration })), ["Project 7001: it has no Data Date"]);
  });

  test("a WBS Summary activity without the mandatory constraint before it", () => {
    assert.deepEqual(messagesFrom(p6({ inside: SITE + mandatoryStart + activity("WS1", { Type: "WBS Summary" }) })), [
      "Activity WS1: it's a WBS Summary activity, which OpenCPM doesn't have. OpenCPM rolls up every WBS by itself.",
    ]);
  });

  test("a bad duration without the two activity codes that share a name", () => {
    const codes = ["71", "72"].map((objectId) => element("ActivityCodeType", { ObjectId: objectId, Name: "TRADES", Scope: "Global" })).join("");
    assert.deepEqual(messagesFrom(p6({ codes, inside: SITE + badDuration })), [BAD_DURATION]);
  });
});

test("an assigned activity code is checked for its code, then its value, then the code in the file, then the value", () => {
  const codes = element("ActivityCodeType", { ObjectId: "71", Name: "TRADES", Scope: "Global" });
  const messageWith = (typeObjectId: string | undefined, valueObjectId: string | undefined) =>
    messagesFrom(p6({ codes, inside: SITE + activity("A1", {}, element("Code", { TypeObjectId: typeObjectId, ValueObjectId: valueObjectId })) }));
  assert.deepEqual(messageWith(undefined, undefined), ["Activity A1: one of its activity codes names no activity code"]);
  assert.deepEqual(messageWith("999", undefined), ["Activity A1: one of its activity codes names no value"]);
  assert.deepEqual(messageWith("999", "998"), ["Activity A1: one of its activity codes isn't in this file (ObjectId 999). Export the project from P6 again."]);
});

test("a relationship between two projects says so for the end that isn't in the file, unless that end names no activity", () => {
  const messageWith = (ends: Fields) =>
    messagesFrom(
      p6({
        inside:
          SITE +
          activity("A1", { ObjectId: "1" }) +
          element("Relationship", { PredecessorActivityObjectId: "1", PredecessorProjectObjectId: "888", SuccessorProjectObjectId: "777", Type: "Finish to Start", Lag: "0", ...ends }),
      }),
    );
  assert.deepEqual(messageWith({}), ["Relationship from A1: it has no successor"]);
  assert.deepEqual(messageWith({ PredecessorActivityObjectId: "999" }), ["A relationship: its predecessor is in another project"]);
});
