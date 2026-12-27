import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { parseProject, readSchedule, writeProject, type Schedule } from "@opencpm/lang";
import { canonical } from "@opencpm/lang/testkit";
import { importP6Xml } from "../src/read.ts";
import { activity, element, p6, read, relationship, wbs } from "./p6File.ts";
import { exportP6Xml } from "./p6Schema.ts";

const LONG = "LEVEL-02-EAST-WING-INTERIOR-FRAMING-AREA";
assert.equal(LONG.length, 40);

const SITE = wbs("100", "SITE", "Sitework");
const codeType = (objectId: string, name: string, scope = "Global") => element("ActivityCodeType", { ObjectId: objectId, Name: name, Scope: scope });
const codeValue = (objectId: string, codeTypeObjectId: string, value: string) => element("ActivityCode", { ObjectId: objectId, CodeTypeObjectId: codeTypeObjectId, CodeValue: value });
const assigned = (typeObjectId: string, valueObjectId: string) => element("Code", { TypeObjectId: typeObjectId, ValueObjectId: valueObjectId });

const activityIds = (ids: readonly string[]) => read(p6({ inside: SITE + ids.map((id) => activity(id)).join("") })).schedule.activities.map(({ id }) => id);
const wbsPaths = (inside: string, separator = ".") => read(p6({ project: { WBSCodeSeparator: separator }, inside: inside + activity("A1", { WBSObjectId: "99" }) })).schedule.wbs.map(({ path }) => path);
const codeNames = (codes: string, inside = "") => read(p6({ codes, inside: inside + SITE + activity("A1") })).schedule.codes.map(({ name }) => name);
const problems = (xml: string) => importP6Xml(xml).diagnostics.map(({ code, message }) => [code, message]);

function survivesTextAndP6Xml(schedule: Schedule) {
  const { schedule: fromText, diagnostics } = parseProject(writeProject(schedule));
  assert.deepEqual(diagnostics, []);
  assert.ok(fromText);
  assert.deepEqual(canonical(fromText), canonical(schedule));
  const again = read(exportP6Xml(schedule).xml);
  assert.deepEqual(again.shortenedIds, []);
  assert.deepEqual(again.schedule.activities.map(({ id, wbs, codes }) => [id, wbs, codes]).sort(), schedule.activities.map(({ id, wbs, codes }) => [id, wbs, codes]).sort());
}

describe("CPM-191: an ID or code longer than P6 Professional holds is shortened to 40 characters and listed in full", () => {
  for (const length of [41, 60, 300]) {
    test(`a project ID, a WBS code, an activity code name and an Activity ID of ${length} characters`, () => {
      const long = (first: string) => first.padEnd(length, "x");
      const short = (first: string) => first.padEnd(40, "x");
      const { schedule, shortenedIds, shortenedNames } = read(
        p6({
          project: { Id: long("P") },
          codes: codeType("71", long("C")) + codeValue("710", "71", "N"),
          inside: SITE + wbs("101", long("W"), "Utilities", "100") + activity(long("A"), { Name: "Pour slab", WBSObjectId: "101" }, assigned("71", "710")),
        }),
      );
      assert.equal(schedule.project.id, short("P"));
      assert.deepEqual(schedule.wbs.map(({ path }) => path), [["SITE"], ["SITE", short("W")]]);
      assert.deepEqual(schedule.codes.map(({ name }) => name), [short("C")]);
      assert.deepEqual(schedule.activities.map(({ id, wbs, codes }) => [id, wbs, codes]), [[short("A"), ["SITE", short("W")], [{ type: short("C"), value: "N" }]]]);
      assert.deepEqual(shortenedIds, [
        { of: "project", id: short("P"), fullId: long("P") },
        { of: "wbs", id: `SITE.${short("W")}`, fullId: long("W") },
        { of: "code", id: short("C"), fullId: long("C") },
        { of: "activity", id: short("A"), fullId: long("A") },
      ]);
      assert.deepEqual(shortenedNames, []);
      survivesTextAndP6Xml(schedule);
    });
  }

  test("40 characters load as they are, and nothing is listed", () => {
    const { schedule, shortenedIds } = read(
      p6({ project: { Id: LONG }, codes: codeType("71", LONG), inside: wbs("100", LONG, "Sitework") + activity(LONG) }),
    );
    assert.deepEqual([schedule.project.id, schedule.wbs[0]?.path, schedule.codes[0]?.name, schedule.activities[0]?.id], [LONG, [LONG], LONG, LONG]);
    assert.deepEqual(shortenedIds, []);
  });

  test("a cut never splits an emoji, and a project ID never ends in a space", () => {
    const { schedule } = read(p6({ project: { Id: `${"P".repeat(39)} 2027` }, inside: wbs("100", `${"W".repeat(39)}\u{1F3D7} crane`, "Sitework") + activity("A1") }));
    assert.equal(schedule.project.id, "P".repeat(39));
    assert.deepEqual(schedule.wbs[0]?.path, ["W".repeat(39)]);
  });
});

describe("CPM-191: shortened IDs and codes stay unique", () => {
  test("IDs that differ only after character 40 are numbered in file order, and the same file always gives the same result", () => {
    const xml = p6({ inside: SITE + ["-A", "-B", "-C"].map((end) => activity(LONG + end)).join("") });
    const { schedule, shortenedIds } = read(xml);
    const ids = [LONG, `${LONG.slice(0, 38)}-2`, `${LONG.slice(0, 38)}-3`];
    assert.deepEqual(schedule.activities.map(({ id }) => id), ids);
    assert.deepEqual(shortenedIds, ["-A", "-B", "-C"].map((end, i) => ({ of: "activity", id: ids[i], fullId: LONG + end })));
    assert.deepEqual(read(xml), read(xml));
  });

  test("a two-digit number still fits in 40 characters", () => {
    const ids = activityIds(Array.from({ length: 11 }, (_, n) => `${LONG}-${n}`));
    assert.equal(ids[10], `${LONG.slice(0, 37)}-11`);
    assert.equal(new Set(ids).size, 11);
  });

  test("an ID that already fits never changes, wherever it sits in the file", () => {
    const second = `${LONG.slice(0, 38)}-2`;
    assert.deepEqual(activityIds([`${LONG}-A`, LONG, second]), [`${LONG.slice(0, 38)}-3`, LONG, second]);
    assert.deepEqual(wbsPaths(wbs("100", `${LONG}-A`, "One") + wbs("101", LONG, "Two")), [[second], [LONG]]);
    assert.deepEqual(codeNames(codeType("71", `${LONG}-A`) + codeType("72", LONG)), [second, LONG]);
  });

  test("upper and lower case are different IDs, as they are when they fit", () => {
    const lower = LONG.toLowerCase();
    assert.deepEqual(activityIds([`${LONG}-A`, `${lower}-A`, "A1", "a1"]), [LONG, lower, "A1", "a1"]);
  });

  test("a WBS code only has to be unique beside its siblings", () => {
    const inside = SITE + wbs("200", "ROOF", "Roof") + wbs("101", `${LONG}-A`, "One", "100") + wbs("201", `${LONG}-B`, "Two", "200") + wbs("202", `${LONG}-C`, "Three", "200");
    assert.deepEqual(wbsPaths(inside), [["SITE"], ["ROOF"], ["SITE", LONG], ["ROOF", LONG], ["ROOF", `${LONG.slice(0, 38)}-2`]]);
  });

  test("a WBS code is numbered with _ when - is the project's WBS code separator", () => {
    const long = "W".repeat(41);
    assert.deepEqual(wbsPaths(wbs("100", `${long}A`, "One") + wbs("101", `${long}B`, "Two"), "-"), [["W".repeat(40)], [`${"W".repeat(38)}_2`]]);
  });

  test("an activity code name is unique across Global and Project codes", () => {
    assert.deepEqual(codeNames(codeType("71", `${LONG}-A`), codeType("72", `${LONG}-B`, "Project")), [LONG, `${LONG.slice(0, 38)}-2`]);
  });

  test("an activity code replaced by a later one with its ObjectId takes no name", () => {
    assert.deepEqual(codeNames(codeType("71", LONG) + codeType("71", "Phase") + codeType("72", `${LONG}-A`)), ["Phase", LONG]);
  });

  test("relationships, WBS paths, code assignments and what's kept about each activity follow the shortened ones", () => {
    const [first, second] = [LONG, `${LONG.slice(0, 38)}-2`];
    const { schedule, activities, shortenedNames } = read(
      p6({
        codes: codeType("71", `${LONG}-A`) + codeType("72", `${LONG}-B`) + codeValue("710", "71", "N") + codeValue("720", "72", "S"),
        inside:
          wbs("100", `${LONG}-A`, "One") +
          wbs("101", `${LONG}-B`, "W".repeat(101)) +
          wbs("102", "UTIL", "Utilities", "101") +
          activity(`${LONG}-A`, { ObjectId: "1" }, assigned("71", "710")) +
          activity(`${LONG}-B`, { ObjectId: "2", WBSObjectId: "102", Type: "Resource Dependent", Name: "A".repeat(121) }, assigned("72", "720")) +
          activity("A3", { ObjectId: "3", WBSObjectId: "101" }) +
          relationship(1, 2, "Finish to Start") +
          relationship(2, 3, "Finish to Start"),
      }),
    );
    assert.deepEqual(
      schedule.activities.map(({ id, wbs, codes, predecessors }) => [id, wbs, codes, predecessors.map((predecessor) => predecessor.id)]),
      [
        [first, [first], [{ type: first, value: "N" }], []],
        [second, [second, "UTIL"], [{ type: second, value: "S" }], [first]],
        ["A3", [second], [], [second]],
      ],
    );
    assert.deepEqual([...activities].map(([id, { objectId, limitations }]) => [id, objectId, limitations]), [[first, "1", []], [second, "2", ["resource-dependent"]], ["A3", "3", []]]);
    assert.deepEqual(shortenedNames.map(({ of, id }) => [of, id]), [["wbs", second], ["activity", second]]);
    survivesTextAndP6Xml(schedule);
  });
});

describe("CPM-191: shortening hides no other problem", () => {
  const full = `${LONG}-A`;

  test("two WBS side by side with one long code are still refused", () => {
    assert.deepEqual(problems(p6({ inside: wbs("100", full, "One") + wbs("101", full, "Two") + activity("A1") })), [["C0502", `WBS ${full}: two WBS side by side have this code, "One" and "Two"`]]);
  });

  test("two activity codes with one long name are still refused", () => {
    assert.deepEqual(problems(p6({ codes: codeType("71", full) + codeType("72", full) })), [["C0514", `Activity code "${full}": two Global activity codes have this name`]]);
  });

  test("two activities with one long Activity ID both come in with one ID, which the checks on the schedule refuse", () => {
    const { schedule } = read(p6({ inside: SITE + activity(full) + activity(full) }));
    assert.deepEqual(schedule.activities.map(({ id }) => id), [LONG, LONG]);
    assert.deepEqual(readSchedule(schedule).diagnostics.map(({ code }) => code), ["C0501"]);
  });

  test("a character OpenCPM doesn't take is refused after character 40 too", () => {
    assert.deepEqual(problems(p6({ inside: SITE + activity(`${LONG} A`) })), [["C0801", `Activity "${LONG} A": an Activity ID can't have a space`]]);
    assert.deepEqual(problems(p6({ inside: wbs("100", `${LONG}.A`, "Sitework") + activity("A1") })), [["C0509", `WBS "Sitework": the WBS code "${LONG}.A" can't have a "." in it`]]);
    assert.deepEqual(problems(p6({ project: { Id: `${LONG}\nA` } })), [["C0802", `Project "${LONG}\\nA": a Project ID has to be on one line`]]);
  });
});
